/**
 * The PetKit-style summary of a device: one status line, three key figures,
 * the one action an owner reaches for most, and a few secondary ones.
 * Shared by the Home card and the device page so they never disagree.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PkDevice } from '../ha/petkit';
import { deviceIdOf, useAddon } from '../addon/store';
import { useHA } from '../ha/store';
import { relativeTime } from '../lib/format';
import { feederView, fountainView, isOnline, litterView, reader } from './view-models';

export type Tone = 'default' | 'success' | 'warning' | 'danger';

export interface Stat {
  key: string;
  label: string;
  value: string;
  tone: Tone;
  /** 0..100 when the figure is a level, for a progress ring. */
  pct?: number | null;
}

export interface Action {
  key: string;
  label: string;
  domain: string;
  service: string;
  entityId: string;
  data?: Record<string, unknown>;
}

export interface Summary {
  online: boolean | null;
  headline: string;
  tone: Tone;
  stats: Stat[];
  primary: Action | null;
  secondary: Action[];
  /** Entity keys the summary already shows, so "all values" can skip them. */
  covered: string[];
}

/** "18:05" without Intl (Hermes' Date locale support is not to be relied on). */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Re-renders every half minute, for lines that count down ("cleans in 4 min"). */
function useTick(ms = 30_000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function useSummary(device: PkDevice): Summary {
  useTick();
  const { t } = useTranslation();
  const { states } = useHA();
  const { visitsToday, status: addonStatus } = useAddon();
  const r = reader(device, states);
  const online = isOnline(device, states);
  const button = (key: string, label: string): Action | null =>
    device.byKey[key]
      ? { key, label, domain: 'button', service: 'press', entityId: device.byKey[key] }
      : null;
  const base = { online, primary: null as Action | null, secondary: [] as Action[] };

  if (online === false) {
    return { ...base, headline: t('summary.offline'), tone: 'danger', stats: [], covered: [] };
  }

  if (device.kind === 'feeder') {
    const v = feederView(device, states);
    const hopper = v.hoppers.every((h) => h === 0)
      ? { value: t('summary.feeder.empty'), tone: 'danger' as Tone }
      : v.foodLow
        ? { value: t('summary.feeder.low'), tone: 'warning' as Tone }
        : { value: t('summary.feeder.full'), tone: 'success' as Tone };
    let headline: string;
    if (v.error) headline = v.error;
    else if (v.feeding) headline = t('summary.feeder.feeding');
    else if (v.eating) headline = t('summary.feeder.eating');
    else if (v.nextMeal && v.nextMeal > Date.now())
      headline = v.nextMealAmount
        ? t('summary.feeder.nextMealAmount', { time: clock(v.nextMeal), amount: v.nextMealAmount })
        : t('summary.feeder.nextMeal', { time: clock(v.nextMeal) });
    else if (v.lastFeed) headline = t('summary.feeder.lastFeed', { when: relativeTime(v.lastFeed) });
    else headline = t('summary.ready');

    const feed = button('feed', t('actions.feed')) ?? button('feed_hopper_1', t('actions.feedHopper', { n: 1 }));
    return {
      ...base,
      headline,
      tone: v.error ? 'danger' : v.foodLow ? 'warning' : 'default',
      stats: [
        { key: 'hopper', label: t('summary.feeder.hopper'), ...hopper },
        {
          key: 'dispensed',
          label: t('summary.feeder.today'),
          value: v.dispensedToday !== null ? `${Math.round(v.dispensedToday)} g` : '–',
          tone: 'default',
        },
        {
          key: 'desiccant',
          label: t('summary.feeder.desiccant'),
          value: v.desiccantDays !== null ? t('summary.days', { n: Math.round(v.desiccantDays) }) : '–',
          tone: v.desiccantDays !== null && v.desiccantDays <= 3 ? 'warning' : 'default',
        },
      ],
      primary: feed,
      secondary: [
        button('feed_hopper_2', t('actions.feedHopper', { n: 2 })),
        button('reset_desiccant', t('actions.resetDesiccant')),
      ].filter(Boolean) as Action[],
      covered: ['hopper_level', 'hopper1_level', 'hopper2_level', 'food_low', 'total_dispensed', 'desiccant_days', 'next_meal', 'next_meal_amount', 'last_feed', 'feeding', 'eating', 'device_status', 'error'],
    };
  }

  if (device.kind === 'litter') {
    const v = litterView(device, states);
    let headline: string;
    if (v.error) headline = v.error;
    else if (v.working) headline = t(`summary.litter.status.${v.status}`, { defaultValue: v.status ?? '' });
    else if (v.occupied) headline = t('summary.litter.occupied');
    else if (v.cleansAt) headline = t('summary.litter.cleansIn', { n: Math.max(1, Math.ceil((v.cleansAt - Date.now()) / 60_000)) });
    else if (v.wasteFull) headline = t('summary.litter.wasteFull');
    else if (v.lastClean) headline = t('summary.litter.lastClean', { when: relativeTime(v.lastClean) });
    else headline = t('summary.ready');
    return {
      ...base,
      headline,
      tone: v.error || v.wasteFull ? 'danger' : v.working || v.occupied ? 'warning' : 'default',
      stats: [
        // A box whose `sandPercent` has never been above 0 is not measuring it
        // (the add-on's devices/consumables.py); its litter WEIGHT is real.
        v.litterPct !== null && (v.litterPct > 0 || !v.litterGrams)
          ? {
              key: 'litter',
              label: t('summary.litter.litter'),
              value: `${Math.round(v.litterPct)} %`,
              tone: v.litterPct < 25 ? 'warning' : 'default',
              pct: v.litterPct,
            }
          : {
              key: 'litter',
              label: t('summary.litter.litter'),
              value: v.litterGrams ? `${(v.litterGrams / 1000).toFixed(1).replace('.', t('care.decimal'))} kg` : '–',
              tone: 'default',
            },
        {
          key: 'waste',
          label: t('summary.litter.waste'),
          value: v.wasteFull ? t('summary.litter.full') : t('summary.litter.ok'),
          tone: v.wasteFull ? 'danger' : 'success',
        },
        {
          // The box's own `usedTimes` stays 0 all day on a T5, so this counts
          // the visits the add-on recorded today instead.
          key: 'visits',
          label: t('summary.litter.visitsToday'),
          value:
            addonStatus === 'ready'
              ? String(visitsToday[deviceIdOf(device) ?? -1] ?? 0)
              : v.usedTimes
                ? String(Math.round(v.usedTimes))
                : '–',
          tone: 'default',
        },
      ],
      primary: button('cleaning_start', t('actions.clean')),
      secondary: [
        button('level_litter', t('actions.level')),
        button('deodorize', t('actions.deodorize')),
        button('dump_litter', t('actions.dump')),
      ].filter(Boolean) as Action[],
      covered: ['litter_percent', 'waste_bin', 'used_times', 'last_clean', 'device_status', 'pet_occupied', 'error'],
    };
  }

  if (device.kind === 'fountain') {
    const v = fountainView(device, states);
    const p = r.has('ctw3_power') ? 'ctw3_' : r.has('w5_power') ? 'w5_' : '';
    const cleanLeft = r.num(`${p}clean_days`);
    let headline: string;
    if (v.powered === false) headline = t('summary.fountain.off');
    else if (v.waterLow) headline = t('summary.fountain.waterLow');
    else if (cleanLeft === 0) headline = t('summary.fountain.cleanDue');
    else if (v.drinking) headline = t('summary.fountain.drinking');
    else if (v.running) headline = t('summary.fountain.running');
    // Powered but not pumping is not "paused": in smart mode the pump only
    // runs while a cat is near, and between runs it rests.
    else if (v.mode === 'smart') headline = t('summary.fountain.smartIdle');
    else if (v.lastDrink) headline = t('summary.fountain.lastDrink', { when: relativeTime(v.lastDrink) });
    else headline = t('summary.fountain.idle');

    const powerId = device.byKey[`${p}power`];
    const primary: Action | null = powerId
      ? {
          key: 'power',
          label: v.powered === false ? t('actions.start') : t('actions.pause'),
          domain: 'switch',
          service: v.powered === false ? 'turn_on' : 'turn_off',
          entityId: powerId,
        }
      : button(v.running ? 'pause_fountain' : 'resume_fountain', v.running ? t('actions.pause') : t('actions.start'));

    return {
      ...base,
      headline,
      tone: v.waterLow || cleanLeft === 0 ? 'warning' : 'default',
      stats: [
        {
          key: 'drinks',
          label: t('summary.fountain.drinks'),
          value: v.drinksToday !== null ? `${Math.round(v.drinksToday)}×` : '–',
          tone: 'default',
        },
        {
          key: 'filter',
          label: t('summary.fountain.filter'),
          value: v.filterPct !== null ? `${Math.round(v.filterPct)} %` : '–',
          tone: v.filterPct !== null && v.filterPct < 15 ? 'warning' : 'default',
          pct: v.filterPct,
        },
        {
          key: 'battery',
          label: t('summary.fountain.battery'),
          value: v.battery !== null ? `${Math.round(v.battery)} %` : '–',
          tone: v.battery !== null && v.battery < 20 ? 'warning' : 'default',
          pct: v.battery,
        },
      ],
      primary,
      // Refill, flush and water change exist only on fountains with their own
      // tanks and pump (W7H); a CTW3 is filled by hand and has none of them.
      secondary: [
        button('fountain_refill', t('actions.refill')),
        button('fountain_water_change', t('actions.waterChange')),
        button('fountain_flush', t('actions.flush')),
        button(`${p}mark_cleaned`, t('actions.cleaned')),
        button(`${p}reset_filter`, t('actions.resetFilter')) ?? button('reset_filter', t('actions.resetFilter')),
      ].filter(Boolean) as Action[],
      covered: [`${p}clean_days`, `${p}mark_cleaned`, `${p}drinks_today`, `${p}filter`, `${p}battery`, `${p}running`, `${p}drinking`, `${p}water_lack`, `${p}power`, `${p}last_drink`],
    };
  }

  return { ...base, headline: t(`kinds.${device.kind}`), tone: 'default', stats: [], covered: [] };
}

