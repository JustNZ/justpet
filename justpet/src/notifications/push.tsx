/**
 * Push notifications: this phone's Expo push token, registered with the
 * add-on, which decides when something is worth a push (its `notify/`
 * package) and sends it through Expo.
 *
 * The owner picks the kinds -- health, faults, care -- and the choice lives
 * on the add-on with the token, so it applies while the app is closed. The
 * registration is renewed on every start: the token can change, and it
 * carries HA's names for the devices, which the add-on would otherwise not
 * know (a push should say "Katzentoilette", not "PetKit Pura Max").
 *
 * A tap opens the device or the cat the push was about.
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { useAddon } from '../addon/store';
import { useHA } from '../ha/store';
import i18n from '../lib/i18n';

export type PushCategory = 'health' | 'fault' | 'care';
export const PUSH_CATEGORIES: PushCategory[] = ['health', 'fault', 'care'];

const PREF_KEY = 'justpet.push';

interface Pref {
  enabled: boolean;
  categories: PushCategory[];
}

const DEFAULT_PREF: Pref = { enabled: false, categories: PUSH_CATEGORIES };

export type PushState = 'off' | 'working' | 'on' | 'denied' | 'unavailable' | 'failed';

interface PushContextValue {
  pref: Pref;
  state: PushState;
  error: string | null;
  setEnabled: (on: boolean) => Promise<void>;
  setCategory: (category: PushCategory, on: boolean) => Promise<void>;
  sendTest: () => Promise<void>;
}

const PushContext = createContext<PushContextValue | null>(null);

// A push that arrives while the app is open is shown like any other.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function loadPref(): Promise<Pref> {
  try {
    const raw = await SecureStore.getItemAsync(PREF_KEY);
    if (!raw) return DEFAULT_PREF;
    const p = JSON.parse(raw) as Partial<Pref>;
    return {
      enabled: !!p.enabled,
      categories: (p.categories ?? PUSH_CATEGORIES).filter((c): c is PushCategory => PUSH_CATEGORIES.includes(c)),
    };
  } catch {
    return DEFAULT_PREF;
  }
}

function savePref(p: Pref) {
  void SecureStore.setItemAsync(PREF_KEY, JSON.stringify(p)).catch(() => undefined);
}

/** Permission, asked for only when `ask`; then the Expo token. */
async function expoToken(ask: boolean): Promise<string | 'denied'> {
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== 'granted') return 'denied';
  const projectId = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
  const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  return data;
}

export function PushProvider({ children }: { children: ReactNode }) {
  const { status, push } = useAddon();
  const { devices } = useHA();
  const [pref, setPref] = useState<Pref | null>(null);
  const [state, setState] = useState<PushState>('off');
  const [error, setError] = useState<string | null>(null);
  const token = useRef<string | null>(null);

  useEffect(() => {
    void loadPref().then(setPref);
  }, []);

  // HA's names, so the push reads like the app does.
  const names = useMemo(() => Object.fromEntries(devices.map((d) => [d.ident, d.name])), [devices]);
  const namesKey = JSON.stringify(names);

  const register = useCallback(
    async (p: Pref, ask: boolean) => {
      if (Platform.OS === 'web') {
        setState('unavailable');
        return;
      }
      setState('working');
      setError(null);
      try {
        const tok = await expoToken(ask);
        if (tok === 'denied') {
          setState('denied');
          return;
        }
        token.current = tok;
        await push('register', {
          token: tok,
          lang: i18n.language,
          categories: p.categories,
          names: JSON.parse(namesKey) as Record<string, string>,
        });
        setState('on');
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        // An add-on from before 2.10 has no /api/push: say so, not "404".
        setError(msg.startsWith('404') ? i18n.t('settings.push.addonTooOld') : msg);
        setState('failed');
      }
    },
    [push, namesKey],
  );

  // On start (and when the names change): renew what is switched on.
  useEffect(() => {
    if (!pref?.enabled || status !== 'ready') return;
    void register(pref, false);
  }, [pref, status, register]);

  const setEnabled = useCallback(
    async (on: boolean) => {
      if (!pref) return;
      const next = { ...pref, enabled: on };
      setPref(next);
      savePref(next);
      if (on) {
        await register(next, true);
        return;
      }
      setState('off');
      try {
        const tok = token.current ?? (await expoToken(false));
        if (tok !== 'denied') await push('unregister', { token: tok });
      } catch {
        // Unregistering is a courtesy: a token the add-on keeps only costs a
        // push the phone will not show, and Expo reports it gone in time.
      }
    },
    [pref, push, register],
  );

  const setCategory = useCallback(
    async (category: PushCategory, on: boolean) => {
      if (!pref) return;
      const categories = PUSH_CATEGORIES.filter((c) => (c === category ? on : pref.categories.includes(c)));
      const next = { ...pref, categories };
      setPref(next);
      savePref(next);
      if (next.enabled) await register(next, false);
    },
    [pref, register],
  );

  const sendTest = useCallback(async () => {
    if (!token.current) throw new Error('not registered');
    await push('test', { token: token.current });
  }, [push]);

  const value = useMemo<PushContextValue>(
    () => ({ pref: pref ?? DEFAULT_PREF, state, error, setEnabled, setCategory, sendTest }),
    [pref, state, error, setEnabled, setCategory, sendTest],
  );

  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushContextValue {
  const ctx = useContext(PushContext);
  if (!ctx) throw new Error('usePush outside PushProvider');
  return ctx;
}

/**
 * Opens what a tapped push was about. Rendered inside the navigator; waits
 * for HA's device list, since the push names a device by its add-on
 * identifier and the screens take HA's id.
 */
export function NotificationTaps() {
  const response = Notifications.useLastNotificationResponse();
  const { devices } = useHA();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    const ident = (response.notification.request.content.data as { ident?: unknown } | undefined)?.ident;
    if (typeof ident !== 'string') {
      handled.current = id;
      return;
    }
    const device = devices.find((d) => d.ident === ident);
    if (!device) return; // HA not loaded yet; runs again when it is
    handled.current = id;
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    router.push({ pathname: device.kind === 'pet' ? '/pet/[id]' : '/device/[id]', params: { id: device.id } });
  }, [response, devices]);

  return null;
}
