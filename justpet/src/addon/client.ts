/**
 * Reaching the petkit-local add-on THROUGH Home Assistant, the way the
 * sidebar panel does: Ingress.
 *
 * Timeline, recordings and pet pictures live only in the add-on, not in HA's
 * entities. Ingress lets the app read them with nothing but the HA login it
 * already has, from anywhere HA itself is reachable (LAN, Nabu Casa, a
 * reverse proxy), and the Supervisor stamps every request with the signed-in
 * user -- so the add-on's own role check (`web/roles.py`) applies to the app
 * exactly as it does to the panel. The add-on's direct port, which has no
 * authentication at all, is never used.
 *
 * The handshake, all over the HA WebSocket (`supervisor/api`):
 *   1. find the add-on's slug among HA's panels,
 *   2. `/addons/{slug}/info` -> its `ingress_url`,
 *   3. `/ingress/session`    -> a session token, sent as the
 *      `ingress_session` cookie on every request (HA's ingress view reads only
 *      that cookie), kept alive with `/ingress/validate_session`.
 */

type WS = <T = unknown>(msg: Record<string, unknown>) => Promise<T>;

interface Panel {
  url_path?: string;
  title?: string | null;
  component_name?: string;
  config?: { addon?: string; ingress?: string } | null;
}

export class AddonError extends Error {
  constructor(public code: 'not_found' | 'forbidden' | 'http' | 'network', message: string) {
    super(message);
  }
}

/** Revalidating well inside the Supervisor's session lifetime. */
const KEEPALIVE_MS = 4 * 60_000;

export class AddonClient {
  private session: string | null = null;
  private ingressPath: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private connecting: Promise<void> | null = null;

  constructor(
    private baseUrl: string,
    private ws: WS,
  ) {}

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** `https://ha/api/hassio_ingress/<token>/` -- ends in a slash. */
  get root(): string | null {
    return this.ingressPath ? `${this.baseUrl}${this.ingressPath}` : null;
  }

  /** Headers that make a plain URL (image, video) pass Ingress. */
  get headers(): Record<string, string> {
    return this.session ? { Cookie: `ingress_session=${this.session}` } : {};
  }

  /** Absolute URL for an add-on-relative path like `api/media/x.mp4`. */
  url(path: string): string {
    return `${this.root ?? ''}${path.replace(/^\/+/, '')}`;
  }

  ensure(): Promise<void> {
    if (this.session && this.ingressPath) return Promise.resolve();
    if (!this.connecting) {
      this.connecting = this.connect().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  private async connect(): Promise<void> {
    if (!this.ingressPath) {
      const panels = await this.ws<Record<string, Panel>>({ type: 'get_panels' });
      const slug = findSlug(Object.values(panels ?? {}));
      if (!slug) throw new AddonError('not_found', 'petkit-local add-on panel not found');
      const info = await this.ws<{ ingress_url?: string | null }>({
        type: 'supervisor/api',
        endpoint: `/addons/${slug}/info`,
        method: 'get',
      });
      if (!info?.ingress_url) throw new AddonError('not_found', 'add-on has no ingress URL');
      this.ingressPath = info.ingress_url.endsWith('/') ? info.ingress_url : `${info.ingress_url}/`;
    }
    await this.newSession();
  }

  private async newSession(): Promise<void> {
    const res = await this.ws<{ session: string }>({
      type: 'supervisor/api',
      endpoint: '/ingress/session',
      method: 'post',
    });
    this.session = res.session;
    this.dispose();
    this.timer = setInterval(() => {
      if (!this.session) return;
      void this.ws({
        type: 'supervisor/api',
        endpoint: '/ingress/validate_session',
        method: 'post',
        data: { session: this.session },
      }).catch(() => {
        this.session = null;
      });
    }, KEEPALIVE_MS);
  }

  /** A request to the add-on's panel API; renews the session once on 401. */
  async request(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
    await this.ensure();
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        ...init,
        // `omit` makes iOS leave the Cookie header alone instead of replacing
        // it from its own cookie store.
        credentials: 'omit',
        headers: { ...(init.headers as Record<string, string> | undefined), ...this.headers },
      });
    } catch (e) {
      throw new AddonError('network', String(e));
    }
    if (res.status === 401 && !retried) {
      this.session = null;
      await this.newSession();
      return this.request(path, init, true);
    }
    if (res.status === 403) throw new AddonError('forbidden', 'admin_only');
    if (!res.ok) throw new AddonError('http', `${res.status} ${await res.text().catch(() => '')}`.trim());
    return res;
  }

  async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.request(path, {
      ...init,
      headers: { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) },
    });
    return (await res.json()) as T;
  }
}

/** The add-on's panel, whichever way HA spells its config across versions. */
function findSlug(panels: Panel[]): string | null {
  for (const p of panels) {
    const slug = p.config?.addon ?? p.config?.ingress ?? null;
    if (slug && /petkit/i.test(slug)) return slug;
  }
  for (const p of panels) {
    if (p.url_path && /petkit/i.test(p.url_path) && (p.config?.addon || p.config?.ingress)) {
      return (p.config.addon ?? p.config.ingress) as string;
    }
  }
  return null;
}
