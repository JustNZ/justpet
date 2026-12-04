/**
 * The add-on, as the app sees it: one Ingress client per signed-in HA, the
 * add-on's pets (for names and profile pictures), and the timeline days the
 * user has opened -- kept so the event page can show a session without
 * fetching the whole day again.
 *
 * HA's pet devices (`petkit_pet_<id>`) and the add-on's pets share the id, so
 * `petIdOf` is all it takes to go from one to the other.
 */
import * as ImageManipulator from 'expo-image-manipulator';
import { fetch as expoFetch } from 'expo/fetch';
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
import type { PkDevice } from '../ha/petkit';
import { useHA } from '../ha/store';
import { AddonClient, AddonError } from './client';
import type {
  AddonDevice,
  AddonPet,
  EventDetail,
  FeedStats,
  FeedTarget,
  FilterKey,
  PetHistory,
  PetOverview,
  TimelineDay,
  TimelineSession,
} from './types';

export type AddonStatus = 'idle' | 'connecting' | 'ready' | 'unavailable';

interface AddonContextValue {
  status: AddonStatus;
  error: string | null;
  pets: AddonPet[];
  /** `{uri, headers}` for expo-image / expo-video, or null. */
  source: (path: string | null | undefined) => { uri: string; headers: Record<string, string> } | null;
  thumb: (path: string | null | undefined) => { uri: string; headers: Record<string, string> } | null;
  avatarOf: (petId: number | null | undefined) => { uri: string; headers: Record<string, string> } | null;
  loadDay: (date: string, filter: FilterKey, petId?: number | null) => Promise<TimelineDay>;
  session: (id: number) => TimelineSession | undefined;
  assignPet: (sessionId: number, petId: number | null) => Promise<void>;
  setAvatar: (petId: number, localUri: string) => Promise<void>;
  removeAvatar: (petId: number) => Promise<void>;
  reloadPets: () => Promise<void>;
  retry: () => void;
  /**
   * Litter visits recorded today, per add-on device id -- the Timeline's own
   * visit cards. A T5's `usedTimes` stays 0 all day (see the add-on's
   * web/api/home.py), so this is the count to show instead.
   */
  visitsToday: Record<number, number>;
  /** One stored event with its raw content (`api/timeline/{id}`). */
  eventDetail: (id: number) => Promise<EventDetail>;
  petHistory: (petId: number, days: number) => Promise<PetHistory>;
  petsOverview: () => Promise<PetOverview[]>;
  device: (deviceId: number) => Promise<AddonDevice>;
  feedStats: (deviceId: number, days: number) => Promise<FeedStats>;
  saveFeedSchedule: (deviceId: number, value: FeedTarget['value']) => Promise<void>;
  setFeedPaused: (deviceId: number, paused: boolean) => Promise<void>;
  /** `{uri, headers}` for the device's live HLS through the add-on, or null. */
  liveSource: (deviceId: number) => { uri: string; headers: Record<string, string> } | null;
  /** The add-on's push registration (`web/api/push.py`). */
  push: (action: 'register' | 'unregister' | 'status' | 'test', body: Record<string, unknown>) => Promise<unknown>;
}

const AddonContext = createContext<AddonContextValue | null>(null);

/** HA pet device -> add-on pet id. */
export function petIdOf(device: PkDevice): number | null {
  const m = /^petkit_pet_(\d+)$/.exec(device.ident);
  return m ? Number(m[1]) : null;
}

/** HA device -> add-on device id. */
export function deviceIdOf(device: PkDevice): number | null {
  const m = /^petkit_(\d+)$/.exec(device.ident);
  return m ? Number(m[1]) : null;
}

/** Media paths are relative to the media root; each segment is encoded. */
function mediaPath(rel: string): string {
  return rel.split('/').map(encodeURIComponent).join('/');
}

function localToday(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function base64ToBytes(b64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = chars.indexOf(clean[i]);
    const b = chars.indexOf(clean[i + 1]);
    const c = chars.indexOf(clean[i + 2] ?? 'A');
    const d = chars.indexOf(clean[i + 3] ?? 'A');
    const n = (a << 18) | (b << 12) | ((c & 63) << 6) | (d & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length && i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (o < out.length && i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

export function AddonProvider({ children }: { children: ReactNode }) {
  const { session, status: haStatus, ws } = useHA();
  const [status, setStatus] = useState<AddonStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [pets, setPets] = useState<AddonPet[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [visitsToday, setVisitsToday] = useState<Record<number, number>>({});
  // Bumped whenever the client gets a session, so image sources re-render
  // with the fresh cookie.
  const [, setEpoch] = useState(0);
  const clientRef = useRef<AddonClient | null>(null);
  const sessions = useRef(new Map<number, TimelineSession>());

  const baseUrl = session?.baseUrl;
  useEffect(() => {
    if (!baseUrl || haStatus !== 'connected') return;
    const client = new AddonClient(baseUrl, ws);
    clientRef.current = client;
    setStatus('connecting');
    let cancelled = false;
    client
      .ensure()
      .then(async () => {
        if (cancelled) return;
        setEpoch((e) => e + 1);
        const r = await client.json<{ pets: AddonPet[] }>('api/pets');
        if (cancelled) return;
        setPets(r.pets ?? []);
        setStatus('ready');
        setError(null);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setStatus('unavailable');
        setError(e instanceof AddonError ? e.code : String(e));
      });
    return () => {
      cancelled = true;
      client.dispose();
    };
  }, [baseUrl, haStatus, ws, attempt]);

  // Today's visits per device, refreshed every two minutes once connected.
  useEffect(() => {
    if (status !== 'ready') return;
    let cancelled = false;
    const tick = async () => {
      try {
        const q = new URLSearchParams({ date: localToday(), filter: 'toileting' });
        const day = await clientRef.current?.json<TimelineDay>(`api/timeline?${q.toString()}`);
        if (cancelled || !day) return;
        const counts: Record<number, number> = {};
        for (const s of day.sessions) {
          if (s.kind === 'visit' && s.device_id != null) counts[s.device_id] = (counts[s.device_id] ?? 0) + 1;
        }
        setVisitsToday(counts);
      } catch {
        // Keep the last counts; the next tick tries again.
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 120_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [status]);

  const client = () => {
    const c = clientRef.current;
    if (!c) throw new AddonError('not_found', 'not connected');
    return c;
  };

  const source = useCallback((path: string | null | undefined) => {
    const c = clientRef.current;
    if (!path || !c?.root) return null;
    return { uri: c.url(path), headers: c.headers };
  }, []);

  const media = useCallback(
    (rel: string | null | undefined) => (rel ? source(`api/media/${mediaPath(rel)}`) : null),
    [source],
  );
  const thumb = useCallback(
    (rel: string | null | undefined) => (rel ? source(`api/media/thumb/${mediaPath(rel)}`) : null),
    [source],
  );

  const avatarOf = useCallback(
    (petId: number | null | undefined) => {
      const pet = pets.find((p) => p.id === petId);
      return source(pet?.avatar_url ?? null);
    },
    [pets, source],
  );

  const reloadPets = useCallback(async () => {
    const r = await client().json<{ pets: AddonPet[] }>('api/pets');
    setPets(r.pets ?? []);
  }, []);

  const loadDay = useCallback(async (date: string, filter: FilterKey, petId?: number | null) => {
    const q = new URLSearchParams({ date, filter });
    if (petId != null) q.set('pet', String(petId));
    const day = await client().json<TimelineDay>(`api/timeline?${q.toString()}`);
    for (const s of day.sessions) sessions.current.set(s.id, s);
    return day;
  }, []);

  const assignPet = useCallback(
    async (sessionId: number, petId: number | null) => {
      await client().request(`api/timeline/${sessionId}/pet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pet_id: petId }),
      });
      const s = sessions.current.get(sessionId);
      if (s) {
        const pet = pets.find((p) => p.id === petId);
        sessions.current.set(sessionId, {
          ...s,
          pet_id: petId,
          pet_manual: true,
          pet_name: pet?.name ?? null,
          pet_photo_url: pet?.avatar_url ?? pet?.faces[0]?.url ?? null,
        });
      }
    },
    [pets],
  );

  const setAvatar = useCallback(
    async (petId: number, localUri: string) => {
      // A square, phone-sized JPEG: small to upload, sharp in a 200 pt circle.
      const out = await ImageManipulator.manipulateAsync(localUri, [{ resize: { width: 720 } }], {
        compress: 0.82,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      });
      const c = client();
      await c.ensure();
      // expo/fetch sends a byte array as the raw body; the add-on reads the
      // request body as the image, no multipart.
      const res = await expoFetch(c.url(`api/pets/${petId}/avatar`), {
        method: 'PUT',
        credentials: 'omit',
        headers: { 'Content-Type': 'image/jpeg', ...c.headers },
        body: (() => {
          const bytes = base64ToBytes(out.base64 ?? '');
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        })(),
      });
      if (!res.ok) throw new AddonError('http', `${res.status} ${await res.text().catch(() => '')}`.trim());
      await reloadPets();
    },
    [reloadPets],
  );

  const removeAvatar = useCallback(
    async (petId: number) => {
      await client().request(`api/pets/${petId}/avatar`, { method: 'DELETE' });
      await reloadPets();
    },
    [reloadPets],
  );

  const value = useMemo<AddonContextValue>(
    () => ({
      status,
      error,
      pets,
      source: media,
      thumb,
      avatarOf,
      loadDay,
      session: (id: number) => sessions.current.get(id),
      assignPet,
      setAvatar,
      removeAvatar,
      reloadPets,
      retry: () => setAttempt((a) => a + 1),
      visitsToday,
      eventDetail: (id: number) => client().json<EventDetail>(`api/timeline/${id}`),
      push: (action, body) =>
        client().json<unknown>(`api/push/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      petHistory: (petId: number, days: number) =>
        client().json<PetHistory>(`api/pets/${petId}/history?days=${days}`),
      device: (deviceId: number) => client().json<AddonDevice>(`api/devices/${deviceId}`),
      petsOverview: async () => (await client().json<{ pets: PetOverview[] }>('api/pets/overview')).pets ?? [],
      feedStats: (deviceId: number, days: number) =>
        client().json<FeedStats>(`api/devices/${deviceId}/feed-stats?days=${days}`),
      saveFeedSchedule: async (deviceId: number, value: FeedTarget['value']) => {
        await client().request(`api/devices/${deviceId}/schedule`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: 'feed_schedule', value }),
        });
      },
      setFeedPaused: async (deviceId: number, paused: boolean) => {
        await client().request(`api/devices/${deviceId}/feed-plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused }),
        });
      },
      liveSource: (deviceId: number) => source(`api/devices/${deviceId}/live/stream.m3u8`),
    }),
    [status, error, pets, media, thumb, avatarOf, loadDay, assignPet, setAvatar, removeAvatar, reloadPets, visitsToday],
  );

  return <AddonContext.Provider value={value}>{children}</AddonContext.Provider>;
}

export function useAddon(): AddonContextValue {
  const ctx = useContext(AddonContext);
  if (!ctx) throw new Error('useAddon outside AddonProvider');
  return ctx;
}
