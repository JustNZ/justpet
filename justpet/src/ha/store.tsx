/**
 * The app's one source of truth: the session, the HA connection, the PetKit
 * devices found in HA's registries, and the live state of their entities.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import {
  AuthError,
  ensureFresh,
  loadSession,
  loginWithOAuth,
  loginWithToken,
  logout as doLogout,
  type Session,
} from './auth';
import i18n from '../lib/i18n';
import { HAConnection, type ConnectionStatus } from './connection';
import { applyEntityEvent, domainOf, type StateMap } from './entities';
import {
  buildDevices,
  type DeviceRegistryEntry,
  type EntityRegistryEntry,
  type PkDevice,
} from './petkit';

interface HAContextValue {
  /** undefined while the stored session is being read. */
  session: Session | null | undefined;
  status: ConnectionStatus;
  devices: PkDevice[];
  /** Registries loaded at least once. */
  loaded: boolean;
  states: StateMap;
  loginOAuth: (baseUrl: string) => Promise<boolean>;
  loginToken: (baseUrl: string, token: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  callService: (
    domain: string,
    service: string,
    entityId: string,
    data?: Record<string, unknown>,
  ) => Promise<void>;
  /** Absolute URL for an HA-relative path such as an `entity_picture`. */
  absoluteUrl: (path: string) => string;
  /** One raw WebSocket command, for the add-on client (Ingress). */
  ws: <T = unknown>(msg: Record<string, unknown>) => Promise<T>;
}

const HAContext = createContext<HAContextValue | null>(null);

export function HAProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [devices, setDevices] = useState<PkDevice[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [states, setStates] = useState<StateMap>({});
  const sessionRef = useRef<Session | null>(null);
  const connRef = useRef<HAConnection | null>(null);

  useEffect(() => {
    void loadSession().then(setSession);
  }, []);

  useEffect(() => {
    sessionRef.current = session ?? null;
  }, [session]);

  // One refresh at a time: a reconnect and a foreground kick can ask at once.
  const refreshing = useRef<Promise<Session> | null>(null);
  const getToken = useCallback(async (force = false) => {
    const cur = sessionRef.current;
    if (!cur) throw new AuthError(i18n.t('auth.errors.notSignedIn'));
    if (!refreshing.current) {
      refreshing.current = ensureFresh(cur, force).finally(() => {
        refreshing.current = null;
      });
    }
    const fresh = await refreshing.current;
    if (fresh !== sessionRef.current) {
      sessionRef.current = fresh;
      setSession(fresh);
    }
    return fresh.accessToken;
  }, []);

  const loadRegistries = useCallback(async (conn: HAConnection) => {
    const [devs, ents] = await Promise.all([
      conn.sendMessage<DeviceRegistryEntry[]>({ type: 'config/device_registry/list' }),
      conn.sendMessage<EntityRegistryEntry[]>({ type: 'config/entity_registry/list' }),
    ]);
    const built = buildDevices(devs, ents);
    setDevices(built);
    setLoaded(true);
    return built;
  }, []);

  // One connection per signed-in base URL.
  const baseUrl = session?.baseUrl;
  useEffect(() => {
    if (!baseUrl) return;
    const conn = new HAConnection({ baseUrl, getToken, onStatus: setStatus });
    connRef.current = conn;
    conn.start();

    let unsubStates: (() => void) | null = null;
    let cancelled = false;

    const subscribeStates = (ids: string[]) => {
      unsubStates?.();
      setStates({});
      if (ids.length === 0) return;
      unsubStates = conn.subscribe({ type: 'subscribe_entities', entity_ids: ids }, (ev) =>
        setStates((prev) => applyEntityEvent(prev, ev)),
      );
    };

    const reload = async () => {
      const built = await loadRegistries(conn);
      if (!cancelled) subscribeStates(built.flatMap((d) => d.entities.map((e) => e.entityId)));
    };
    void reload().catch(() => undefined);

    // A device or entity added or renamed in HA (a new cat, a new box).
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const onRegistryChange = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void reload().catch(() => undefined), 1500);
    };
    const unsubDev = conn.subscribe(
      { type: 'subscribe_events', event_type: 'device_registry_updated' },
      onRegistryChange,
    );
    const unsubEnt = conn.subscribe(
      { type: 'subscribe_events', event_type: 'entity_registry_updated' },
      onRegistryChange,
    );

    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') conn.kick();
    });

    return () => {
      cancelled = true;
      if (debounce) clearTimeout(debounce);
      appState.remove();
      unsubStates?.();
      unsubDev();
      unsubEnt();
      conn.close();
      connRef.current = null;
    };
  }, [baseUrl, getToken, loadRegistries]);

  const loginOAuth = useCallback(async (url: string) => {
    const s = await loginWithOAuth(url);
    if (s) setSession(s);
    return s !== null;
  }, []);

  const loginToken = useCallback(async (url: string, token: string) => {
    setSession(await loginWithToken(url, token));
  }, []);

  const logout = useCallback(async () => {
    await doLogout(sessionRef.current);
    setDevices([]);
    setStates({});
    setLoaded(false);
    setSession(null);
  }, []);

  const refresh = useCallback(async () => {
    const conn = connRef.current;
    if (conn) await loadRegistries(conn);
  }, [loadRegistries]);

  const callService = useCallback(
    async (domain: string, service: string, entityId: string, data?: Record<string, unknown>) => {
      const conn = connRef.current;
      if (!conn) throw new Error(i18n.t('connection.status.disconnected'));
      await conn.sendMessage({
        type: 'call_service',
        domain,
        service,
        service_data: data ?? {},
        target: { entity_id: entityId },
      });
    },
    [],
  );

  const ws = useCallback(async <T,>(msg: Record<string, unknown>) => {
    const conn = connRef.current;
    if (!conn) throw new Error(i18n.t('connection.status.disconnected'));
    return conn.sendMessage<T>(msg);
  }, []);

  const absoluteUrl = useCallback(
    (path: string) => (/^https?:\/\//.test(path) ? path : `${baseUrl ?? ''}${path}`),
    [baseUrl],
  );

  const value = useMemo<HAContextValue>(
    () => ({
      session,
      status,
      devices,
      loaded,
      states,
      loginOAuth,
      loginToken,
      logout,
      refresh,
      callService,
      absoluteUrl,
      ws,
    }),
    [session, status, devices, loaded, states, loginOAuth, loginToken, logout, refresh, callService, absoluteUrl, ws],
  );

  return <HAContext.Provider value={value}>{children}</HAContext.Provider>;
}

export function useHA(): HAContextValue {
  const ctx = useContext(HAContext);
  if (!ctx) throw new Error('useHA outside HAProvider');
  return ctx;
}

export function useDevice(id: string | undefined): PkDevice | undefined {
  const { devices } = useHA();
  return devices.find((d) => d.id === id);
}

/** Convenience: the state of one of a device's entities, by the add-on's key. */
export function useKeyState(device: PkDevice | undefined, key: string) {
  const { states } = useHA();
  const id = device?.byKey[key];
  return id ? states[id] : undefined;
}

export { domainOf };
