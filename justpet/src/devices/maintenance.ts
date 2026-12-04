/**
 * Everything that needs looking after, across all devices: consumables with
 * their remaining life, and conditions an owner has to act on (water low,
 * waste bin full, food low).
 *
 * Lifetimes are the add-on's own (`devices/state_tables.py`): desiccant 30
 * days, N50 deodorant 30, N60 spray 45. A fountain filter is reported as a
 * percentage. Each item says how urgent it is and, where the device has one,
 * which button records the replacement.
 */
import { useTranslation } from 'react-i18next';
import type { StateMap } from '../ha/entities';
import type { PkDevice } from '../ha/petkit';
import { useHA } from '../ha/store';
import type { Action } from './summary';
import { feederView, fountainView, isOnline, litterView, reader } from './view-models';

export type Urgency = 'due' | 'soon' | 'ok';

export type CareKind = 'filter' | 'water' | 'battery' | 'clean' | 'desiccant' | 'food' | 'n50' | 'n60' | 'waste' | 'litter';

export interface CareItem {
  id: string;
  device: PkDevice;
  kind: CareKind;
  label: string;
  /** "12 days left", "67 %", "Refill". */
  value: string;
  /** Remaining life 0..100, for a bar; null for a plain condition. */
  pct: number | null;
  urgency: Urgency;
  /** What to do, for an item that is not ok. */
  hint?: string;
  /** Records the replacement (resets the counter). */
  reset?: Action;
}

const DESICCANT_DAYS = 30;
const N50_DAYS = 30;
const N60_DAYS = 45;

function byPct(pct: number, soon = 25, due = 10): Urgency {
  return pct <= due ? 'due' : pct <= soon ? 'soon' : 'ok';
}

const ORDER: Record<Urgency, number> = { due: 0, soon: 1, ok: 2 };

export function careItems(devices: PkDevice[], states: StateMap, t: (k: string, o?: Record<string, unknown>) => string): CareItem[] {
  const items: CareItem[] = [];

  for (const device of devices) {
    if (device.kind === 'pet' || isOnline(device, states) === false) continue;
    const r = reader(device, states);
    const reset = (key: string, label: string): Action | undefined =>
      device.byKey[key]
        ? { key, label, domain: 'button', service: 'press', entityId: device.byKey[key] }
        : undefined;
    const days = (n: number) => t('summary.days', { n: Math.max(0, Math.round(n)) });

    if (device.kind === 'fountain') {
      const v = fountainView(device, states);
      const p = r.has('ctw3_filter') ? 'ctw3_' : r.has('w5_filter') ? 'w5_' : '';
      items.push({
        id: `${device.id}:water`,
        device,
        kind: 'water',
        label: t('care.water'),
        value: v.waterLow ? t('care.waterLow') : t('care.waterOk'),
        pct: null,
        urgency: v.waterLow ? 'due' : 'ok',
        hint: v.waterLow ? t('care.waterHint') : undefined,
      });
      // The cleaning reminder the add-on keeps (devices/ble/care.py): a
      // countdown from the last "cleaned", unknown until the first one.
      const cleanKey = `${p}clean_days`;
      if (r.has(cleanKey)) {
        const left = r.num(cleanKey);
        const interval = r.num(`${p}clean_interval`) ?? 7;
        items.push({
          id: `${device.id}:clean`,
          device,
          kind: 'clean',
          label: t('care.clean'),
          value: left === null ? t('care.notRecorded') : left <= 0 ? t('care.dueNow') : days(left),
          pct: left === null ? null : (left / interval) * 100,
          urgency: left === null ? 'soon' : left <= 0 ? 'due' : left <= 1 ? 'soon' : 'ok',
          hint: left === null ? t('care.cleanFirst') : t('care.cleanHint'),
          reset: reset(`${p}mark_cleaned`, t('actions.cleaned')),
        });
      }
      if (v.filterPct !== null) {
        const warn = r.on(`${p}filter_warn`);
        items.push({
          id: `${device.id}:filter`,
          device,
          kind: 'filter',
          label: t('care.filter'),
          value: `${Math.round(v.filterPct)} %`,
          pct: v.filterPct,
          urgency: warn ? 'due' : byPct(v.filterPct, 20, 5),
          hint: t('care.filterHint'),
          reset: reset(`${p}reset_filter`, t('actions.resetFilter')) ?? reset('reset_filter', t('actions.resetFilter')),
        });
      }
      if (v.battery !== null) {
        items.push({
          id: `${device.id}:battery`,
          device,
          kind: 'battery',
          label: t('care.battery'),
          value: `${Math.round(v.battery)} %`,
          pct: v.battery,
          urgency: byPct(v.battery, 20, 10),
          hint: t('care.batteryHint'),
        });
      }
    }

    if (device.kind === 'feeder') {
      const v = feederView(device, states);
      const empty = v.hoppers.length > 0 && v.hoppers.every((h) => h === 0);
      if (r.has('food_low') || v.hoppers.some((h) => h !== null)) {
        items.push({
          id: `${device.id}:food`,
          device,
          kind: 'food',
          label: t('care.food'),
          value: empty ? t('summary.feeder.empty') : v.foodLow ? t('summary.feeder.low') : t('summary.feeder.full'),
          pct: null,
          urgency: empty ? 'due' : v.foodLow ? 'soon' : 'ok',
          hint: empty || v.foodLow ? t('care.foodHint') : undefined,
        });
      }
      if (v.desiccantDays === null && r.has('desiccant_days')) {
        // No feeder reports its desiccant: the add-on counts 30 days from the
        // last "replaced" (devices/consumables.py), so until somebody presses
        // it once there is nothing to count from.
        items.push({
          id: `${device.id}:desiccant`,
          device,
          kind: 'desiccant',
          label: t('care.desiccant'),
          value: t('care.notRecorded'),
          pct: null,
          urgency: 'soon',
          hint: t('care.desiccantFirst'),
          reset: reset('reset_desiccant', t('actions.resetDesiccant')),
        });
      } else if (v.desiccantDays !== null) {
        const pct = (v.desiccantDays / DESICCANT_DAYS) * 100;
        items.push({
          id: `${device.id}:desiccant`,
          device,
          kind: 'desiccant',
          label: t('care.desiccant'),
          value: days(v.desiccantDays),
          pct,
          urgency: v.desiccantDays <= 0 ? 'due' : v.desiccantDays <= 5 ? 'soon' : 'ok',
          hint: t('care.desiccantHint'),
          reset: reset('reset_desiccant', t('actions.resetDesiccant')),
        });
      }
    }

    if (device.kind === 'litter') {
      const v = litterView(device, states);
      items.push({
        id: `${device.id}:waste`,
        device,
        kind: 'waste',
        label: t('care.waste'),
        value: v.wasteFull ? t('summary.litter.full') : t('summary.litter.ok'),
        pct: null,
        urgency: v.wasteFull ? 'due' : 'ok',
        hint: v.wasteFull ? t('care.wasteHint') : undefined,
      });
      for (const [kind, key, total, resetKey] of [
        ['n50', 'n50_durability', N50_DAYS, 'reset_n50'],
        ['n60', 'n60_spray_days', N60_DAYS, 'reset_n60'],
      ] as const) {
        const left = r.num(key);
        if (left === null) continue;
        items.push({
          id: `${device.id}:${kind}`,
          device,
          kind,
          label: t(`care.${kind}`),
          value: days(left),
          pct: (left / total) * 100,
          urgency: left <= 0 ? 'due' : left <= 5 ? 'soon' : 'ok',
          hint: t(`care.${kind}Hint`),
          reset: reset(resetKey, t('actions.replaced')),
        });
      }
      const grams = v.litterGrams;
      if (grams !== null && grams > 0) {
        items.push({
          id: `${device.id}:litter`,
          device,
          kind: 'litter',
          label: t('care.litter'),
          value: `${(grams / 1000).toFixed(1).replace('.', t('care.decimal'))} kg`,
          pct: null,
          urgency: 'ok',
        });
      }
    }
  }

  return items.sort((a, b) => ORDER[a.urgency] - ORDER[b.urgency] || (a.pct ?? 101) - (b.pct ?? 101));
}

export function useCare(): CareItem[] {
  const { t } = useTranslation();
  const { devices, states } = useHA();
  return careItems(devices, states, t);
}

/** How many things want attention now (due) -- the tab badge. */
export function useCareCount(): { due: number; soon: number } {
  const items = useCare();
  return {
    due: items.filter((i) => i.urgency === 'due').length,
    soon: items.filter((i) => i.urgency === 'soon').length,
  };
}
