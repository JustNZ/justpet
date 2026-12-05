/**
 * A minimal client for Home Assistant's WebSocket API.
 *
 * One socket for everything: request/response commands (`sendMessage`) and
 * subscriptions (`subscribe`). On a dropped connection it reconnects with
 * backoff, re-authenticates with a fresh token from `getToken`, and re-sends
 * every live subscription, so callers never notice beyond the `status`.
 *
 * Protocol: https://developers.home-assistant.io/docs/api/websocket
 */

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'auth_failed';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
type Sub = { msg: Record<string, unknown>; cb: (event: unknown) => void; id: number };

export class HAError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface ConnectionOptions {
  baseUrl: string;
  /**
   * Called before every (re)authentication; may refresh the token. `force`
   * refreshes even a token that looks valid (HA just refused it). An error
   * with `transient: true` means "try again later", anything else "signed out".
   */
  getToken: (force?: boolean) => Promise<string>;
  onStatus: (status: ConnectionStatus) => void;
}

const MAX_BACKOFF_MS = 30_000;

export class HAConnection {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private subs = new Map<number, Sub>();
  private closed = false;
  private backoff = 1000;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readyWaiters: (() => void)[] = [];
  /** HA refused the last token: refresh before the next attempt, once. */
  private forceRefresh = false;
  status: ConnectionStatus = 'connecting';

  constructor(private opts: ConnectionOptions) {}

  get url(): string {
    return this.opts.baseUrl.replace(/^http/i, 'ws') + '/api/websocket';
  }

  start(): void {
    this.closed = false;
    this.open();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
    this.failPending(new HAError('closed', 'Verbindung geschlossen'));
  }

  /** Reconnect now (e.g. the app came back to the foreground). */
  kick(): void {
    if (this.closed || this.status === 'connected') return;
    if (this.timer) clearTimeout(this.timer);
    this.backoff = 1000;
    this.open();
  }

  private setStatus(s: ConnectionStatus) {
    this.status = s;
    this.opts.onStatus(s);
    if (s === 'connected') {
      const w = this.readyWaiters;
      this.readyWaiters = [];
      w.forEach((f) => f());
    }
  }

  private ready(): Promise<void> {
    if (this.status === 'connected') return Promise.resolve();
    return new Promise((resolve) => this.readyWaiters.push(resolve));
  }

  private open() {
    this.setStatus('connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onmessage = (ev) => {
      let msg: any;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      void this.handle(ws, msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.failPending(new HAError('disconnected', 'Verbindung unterbrochen'));
      if (this.closed || this.status === 'auth_failed') return;
      this.setStatus('disconnected');
      this.timer = setTimeout(() => this.open(), this.backoff);
      this.backoff = Math.min(Math.max(this.backoff * 2, 1000), MAX_BACKOFF_MS);
    };
    ws.onerror = () => {
      // onclose follows and does the work.
    };
  }

  private async handle(ws: WebSocket, msg: any) {
    switch (msg.type) {
      case 'auth_required': {
        let token: string;
        const force = this.forceRefresh;
        try {
          token = await this.opts.getToken(force);
        } catch (e) {
          // No network yet after waking, HA restarting, Nabu Casa slow: keep
          // the session and let onclose retry with backoff. Only a refresh
          // token HA itself refuses means the user has to sign in again.
          if (!(e as { transient?: boolean }).transient) this.setStatus('auth_failed');
          ws.close();
          return;
        }
        ws.send(JSON.stringify({ type: 'auth', access_token: token }));
        return;
      }
      case 'auth_ok':
        this.forceRefresh = false;
        this.backoff = 1000;
        this.resubscribe();
        this.setStatus('connected');
        return;
      case 'auth_invalid':
        // An access token that looked valid but was not (stored expiry off,
        // HA restored from a backup): refresh once and retry before giving up.
        if (!this.forceRefresh) {
          this.forceRefresh = true;
          this.backoff = 0;
        } else {
          this.forceRefresh = false;
          this.setStatus('auth_failed');
        }
        ws.close();
        return;
      case 'result': {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.success) p.resolve(msg.result);
        else p.reject(new HAError(msg.error?.code ?? 'unknown', msg.error?.message ?? 'Fehler'));
        return;
      }
      case 'event': {
        for (const sub of this.subs.values()) {
          if (sub.id === msg.id) sub.cb(msg.event);
        }
        return;
      }
    }
  }

  private failPending(err: Error) {
    const p = this.pending;
    this.pending = new Map();
    p.forEach((x) => x.reject(err));
  }

  private rawSend(msg: Record<string, unknown>): Promise<unknown> {
    const ws = this.ws;
    if (!ws || this.status !== 'connected') {
      return Promise.reject(new HAError('not_connected', 'Nicht verbunden'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ ...msg, id }));
    }).then((r) => r) as Promise<unknown>;
  }

  /** One command, one answer. Waits for the connection if it is (re)connecting. */
  async sendMessage<T = unknown>(msg: Record<string, unknown>): Promise<T> {
    await this.ready();
    return (await this.rawSend(msg)) as T;
  }

  /**
   * A subscription that survives reconnects. `msg` is re-sent after every new
   * authentication, so `cb` keeps receiving events. Returns the unsubscribe.
   */
  subscribe(msg: Record<string, unknown>, cb: (event: unknown) => void): () => void {
    const key = this.nextId++;
    const sub: Sub = { msg, cb, id: -1 };
    this.subs.set(key, sub);
    if (this.status === 'connected') this.sendSub(sub);
    return () => {
      this.subs.delete(key);
      if (sub.id >= 0 && this.status === 'connected') {
        void this.rawSend({ type: 'unsubscribe_events', subscription: sub.id }).catch(() => undefined);
      }
    };
  }

  private sendSub(sub: Sub) {
    const ws = this.ws;
    if (!ws) return;
    const id = this.nextId++;
    sub.id = id;
    this.pending.set(id, { resolve: () => undefined, reject: () => undefined });
    ws.send(JSON.stringify({ ...sub.msg, id }));
  }

  private resubscribe() {
    for (const sub of this.subs.values()) this.sendSub(sub);
  }
}
