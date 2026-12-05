/**
 * Keeps the home screen widget and the Live Activities in step with what the
 * app knows. Both are iOS-only and both are passive: neither can reach HA on
 * its own, so this is the only thing that ever writes to them, and only
 * while the app runs.
 *
 * - The widget gets the Today card's figures (per cat: visits and grams
 *   served; the box's headline; the household's drinks). It is rewritten
 *   only when something on it changed, and once more when the app leaves
 *   the foreground, so what stays on the home screen is the latest.
 * - A Live Activity runs while a litter box cleans or counts down to its
 *   automatic clean after a visit, and while a feeder serves. Without a push
 *   channel an activity the app cannot finish would sit there forever, so
 *   each one carries a stale date, and any left over from a previous run are
 *   ended on start.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { AppState, Platform } from 'react-native';
import { after, type LiveActivity } from 'expo-widgets';
import { petIdOf, useAddon } from '../addon/store';
import type { PetOverview } from '../addon/types';
import { useSummary } from '../devices/summary';
import { feederShape, feederView, isOnline, litterView } from '../devices/view-models';
import type { PkDevice } from '../ha/petkit';
import { useHA } from '../ha/store';
import { petColor } from '../lib/names';
import { deviceRun, type DeviceRunProps } from './device-run';
import { artImageFor, artImageUri, installArtImages } from './images';
import { todayWidget, type TodayWidgetProps, type WidgetTone } from './today-widget';

const IOS = Platform.OS === 'ios';
/** Past this, iOS greys out an activity nobody updated. */
const WORK_STALE_MS = 15 * 60_000;
/** How long a finished run stays on the lock screen. */
const DONE_LINGER_MS = 2 * 60_000;

export function WidgetSync() {
  const { devices } = useHA();
  if (!IOS) return null;
  const box = devices.find((d) => d.kind === 'litter');
  return (
    <>
      {box ? <BoxHeadline device={box} /> : null}
      <TodayWidgetWriter box={box} />
      <RunActivities />
    </>
  );
}

// --- the widget ---------------------------------------------------------------

/** The box's headline as its tile says it, shared with the widget writer. */
let boxLine: { line: string; tone: WidgetTone } | null = null;
const boxListeners = new Set<() => void>();

function BoxHeadline({ device }: { device: PkDevice }) {
  const summary = useSummary(device);
  const { states } = useHA();
  const v = litterView(device, states);
  const online = isOnline(device, states);
  const tone: WidgetTone =
    online === false ? 'offline' : v.error || v.wasteFull ? 'problem' : v.working ? 'busy' : v.binPresent === false ? 'warn' : 'ok';
  const line = summary.headline;
  useEffect(() => {
    if (boxLine?.line === line && boxLine.tone === tone) return;
    boxLine = { line, tone };
    boxListeners.forEach((f) => f());
  }, [line, tone]);
  return null;
}

function useBoxLine() {
  const [value, setValue] = useState(boxLine);
  useEffect(() => {
    const f = () => setValue(boxLine);
    boxListeners.add(f);
    return () => void boxListeners.delete(f);
  }, []);
  return value;
}

function TodayWidgetWriter({ box }: { box: PkDevice | undefined }) {
  const { t } = useTranslation();
  const { devices, states } = useHA();
  const { status, petsOverview, visitsToday } = useAddon();
  const [overview, setOverview] = useState<PetOverview[] | null>(null);
  const line = useBoxLine();
  const last = useRef<string>('');

  const pets = useMemo(() => devices.filter((d) => d.kind === 'pet'), [devices]);
  const fountain = devices.find((d) => d.kind === 'fountain');
  const drinksId = fountain
    ? ['ctw3_drinks_today', 'w5_drinks_today', 'drink_times'].map((k) => fountain.byKey[k]).find(Boolean)
    : undefined;
  const feeders = devices.filter((d) => d.kind === 'feeder');
  // The overview is refetched when a visit or a meal could have changed it.
  const servedKey = feeders.map((f) => feederView(f, states).dispensedToday ?? '').join(',');
  const visitsKey = JSON.stringify(visitsToday);

  useEffect(() => {
    if (status !== 'ready') return;
    void petsOverview()
      .then(setOverview)
      .catch(() => undefined);
  }, [status, petsOverview, visitsKey, servedKey]);

  const drinks = drinksId ? Number(states[drinksId]?.state) : NaN;
  const props: TodayWidgetProps | null = overview
    ? {
        updatedAt: 0,
        cats: pets.map((pet) => {
          const o = overview.find((x) => x.id === petIdOf(pet));
          return {
            name: pet.name,
            color: petColor(petIdOf(pet)),
            visits: o?.today.visits ?? 0,
            ...(o && o.feeder_ids.length ? { grams: o.today.grams } : {}),
          };
        }),
        ...(box && line ? { box: line } : {}),
        ...(Number.isFinite(drinks) ? { drinks } : {}),
        labels: {
          title: t('widgets.title'),
          visits: t('widgets.visits'),
          food: t('widgets.food'),
          drinks: t('widgets.drinks'),
          empty: t('widgets.empty'),
        },
      }
    : null;
  const key = props ? JSON.stringify(props) : '';

  useEffect(() => {
    if (!key || key === last.current) return;
    last.current = key;
    write(JSON.parse(key) as TodayWidgetProps);
  }, [key]);

  // Leaving the foreground: the home screen is what comes next.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background' && last.current) write(JSON.parse(last.current) as TodayWidgetProps);
    });
    return () => sub.remove();
  }, []);

  return null;
}

function write(props: TodayWidgetProps) {
  try {
    todayWidget.updateSnapshot({ ...props, updatedAt: Date.now() });
  } catch {
    // No widget extension in this build (Expo Go, an old dev client).
  }
}

// --- Live Activities ----------------------------------------------------------

interface Run {
  activity: LiveActivity<DeviceRunProps>;
  props: DeviceRunProps;
}

/** What a device is doing that deserves a Live Activity, or null. */
function phaseOf(
  device: PkDevice,
  states: ReturnType<typeof useHA>['states'],
  t: TFunction,
): Omit<DeviceRunProps, 'since' | 'done' | 'image' | 'imageSmall'> & { since?: number } | null {
  if (isOnline(device, states) === false) return null;
  if (device.kind === 'litter') {
    const v = litterView(device, states);
    if (v.working) {
      // Maintenance and the light are states, not runs with an end.
      if (v.status === 'maintenance' || v.status === 'light cycle') return null;
      return {
        kind: 'litter',
        name: device.name,
        line: t(`summary.litter.status.${v.status}`, { defaultValue: v.status ?? '' }),
        caption: t('widgets.runningFor'),
        until: null,
      };
    }
    if (v.cleansAt)
      return {
        kind: 'litter',
        name: device.name,
        line: t('widgets.cleansAuto'),
        caption: t('widgets.untilClean'),
        until: v.cleansAt,
        since: v.lastVisit ?? undefined,
      };
    return null;
  }
  if (device.kind === 'feeder' && feederView(device, states).feeding)
    return { kind: 'feeder', name: device.name, line: t('widgets.feeding'), caption: t('widgets.runningFor'), until: null };
  return null;
}

function RunActivities() {
  const { t } = useTranslation();
  const { devices, states } = useHA();
  const runs = useRef(new Map<string, Run>());
  const cleared = useRef(false);
  const [images, setImages] = useState(false);

  // The device pictures, into the App Group where the extension can read them.
  useEffect(() => {
    void installArtImages().then(() => setImages(true));
  }, []);

  // Whatever a previous run of the app left behind cannot be matched to a
  // device any more (an instance carries no props back): end it.
  useEffect(() => {
    if (cleared.current) return;
    cleared.current = true;
    try {
      for (const a of deviceRun.getInstances()) void a.end('immediate').catch(() => undefined);
    } catch {
      // No Live Activity support in this build.
    }
  }, []);

  const phases = devices
    .filter((d) => d.kind === 'litter' || d.kind === 'feeder')
    .map((d) => {
      const phase = phaseOf(d, states, t);
      const art = artImageFor(d.kind === 'feeder' ? 'feeder' : 'litter', feederShape(d.model));
      return { id: d.id, phase: phase && {
          ...phase,
          image: (images && artImageUri(art)) || '',
          imageSmall: (images && artImageUri(art, true)) || '',
        } };
    });
  const key = JSON.stringify(phases);

  useEffect(() => {
    const now = Date.now();
    for (const { id, phase } of JSON.parse(key) as typeof phases) {
      const run = runs.current.get(id);
      if (phase) {
        const changed =
          !run || run.props.line !== phase.line || run.props.until !== phase.until || run.props.image !== phase.image;
        if (!changed) continue;
        const props: DeviceRunProps = {
          ...phase,
          since: phase.since ?? (run && run.props.line === phase.line ? run.props.since : now),
          done: false,
        };
        const stale = new Date((phase.until ?? now) + WORK_STALE_MS);
        try {
          if (run) {
            void run.activity.update(props, stale).catch(() => undefined);
            run.props = props;
          } else {
            runs.current.set(id, { activity: deviceRun.start(props, 'justpet://', stale), props });
          }
        } catch {
          // Live Activities switched off for the app, or unsupported.
        }
      } else if (run) {
        runs.current.delete(id);
        // A countdown that ended without a clean (the cat came back) just goes.
        const finished = run.props.until === null;
        const done: DeviceRunProps = {
          ...run.props,
          until: null,
          done: true,
          line: t(run.props.kind === 'feeder' ? 'widgets.feederDone' : 'widgets.litterDone'),
        };
        void run.activity
          .end(finished ? after(new Date(now + DONE_LINGER_MS)) : 'immediate', finished ? done : undefined)
          .catch(() => undefined);
      }
    }
  }, [key, t]);

  return null;
}
