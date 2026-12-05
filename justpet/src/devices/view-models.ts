/**
 * What a device page needs to know, read once from Home Assistant's states.
 *
 * Each family's entity keys come from the add-on (`ha/entities/*.py`); a
 * value the device does not report stays `null`, so an illustration can fall
 * back to a neutral picture instead of showing a wrong one. Nothing here
 * reaches the add-on -- it is all derived from HA entities.
 */
import type { EntityState, StateMap } from '../ha/entities';
import type { PkDevice } from '../ha/petkit';

type Reader = {
  state: (key: string) => EntityState | undefined;
  num: (key: string) => number | null;
  on: (key: string) => boolean;
  str: (key: string) => string | null;
  time: (key: string) => number | null;
  has: (key: string) => boolean;
};

export function reader(device: PkDevice, states: StateMap): Reader {
  const state = (key: string) => {
    const id = device.byKey[key];
    return id ? states[id] : undefined;
  };
  const valid = (s: EntityState | undefined) =>
    s && s.state !== 'unavailable' && s.state !== 'unknown' && s.state !== '' ? s : undefined;
  return {
    state,
    has: (key) => key in device.byKey,
    num: (key) => {
      const s = valid(state(key));
      const n = s ? Number(s.state) : NaN;
      return Number.isFinite(n) ? n : null;
    },
    on: (key) => valid(state(key))?.state === 'on',
    str: (key) => valid(state(key))?.state ?? null,
    time: (key) => {
      const s = valid(state(key));
      const t = s ? Date.parse(s.state) : NaN;
      return Number.isFinite(t) ? t : null;
    },
  };
}

const clampPct = (n: number | null) => (n === null ? null : Math.max(0, Math.min(100, n)));

/** Online = at least one entity is not `unavailable` (one availability topic per device). */
export function isOnline(device: PkDevice, states: StateMap): boolean | null {
  const known = device.entities.map((e) => states[e.entityId]).filter(Boolean);
  if (known.length === 0) return null;
  return known.some((s) => s!.state !== 'unavailable');
}

// --- feeder -----------------------------------------------------------------

export type FeederShape = 'infinity' | 'solo' | 'dual';

export interface FeederView {
  shape: FeederShape;
  /** 0..100 per hopper; one entry for single-hopper models. */
  hoppers: (number | null)[];
  bowlPct: number | null;
  foodLow: boolean;
  feeding: boolean;
  eating: boolean;
  desiccantDays: number | null;
  lastFeed: number | null;
  nextMeal: number | null;
  nextMealAmount: number | null;
  dispensedToday: number | null;
  eatenToday: number | null;
  /** The food outlet is jammed. */
  blocked: boolean;
  /** A planned meal was not dispensed. */
  mealMissed: boolean;
  error: string | null;
}

/** Model -> silhouette. D3 is the Infinity; D4S/D4SH carry two hoppers. */
export function feederShape(model: string): FeederShape {
  const m = model.toUpperCase();
  if (m === 'D3') return 'infinity';
  if (m.startsWith('D4S')) return 'dual';
  return 'solo';
}

/**
 * The hopper sensors are binary ("Empty"/"Has food") and `food_low` is a flag,
 * so the fill is a coarse picture, not a measurement: full, low, or empty.
 */
function hopperFill(r: Reader, key: string, foodLow: boolean): number | null {
  const s = r.str(key);
  if (s === null) return foodLow ? 15 : r.has('food_low') ? 70 : null;
  if (/empty/i.test(s)) return 0;
  return foodLow ? 15 : 70;
}

export function feederView(device: PkDevice, states: StateMap): FeederView {
  const r = reader(device, states);
  const shape = feederShape(device.model);
  const foodLow = r.on('food_low');
  const hoppers =
    shape === 'dual'
      ? [hopperFill(r, 'hopper1_level', foodLow), hopperFill(r, 'hopper2_level', foodLow)]
      : [hopperFill(r, 'hopper_level', foodLow)];
  return {
    shape,
    hoppers,
    bowlPct: clampPct(r.num('food_bowl_pct')),
    foodLow,
    feeding: r.on('feeding'),
    eating: r.on('eating'),
    desiccantDays: r.num('desiccant_days'),
    lastFeed: r.time('last_feed'),
    nextMeal: r.time('next_meal') ?? r.time('device_next_meal'),
    nextMealAmount: r.num('next_meal_amount'),
    dispensedToday: r.num('total_dispensed'),
    eatenToday: r.num('amount_eaten'),
    blocked: r.on('food_blocked'),
    mealMissed: r.on('meal_missed'),
    error: errorText(r.str('error')),
  };
}

// --- litter box -------------------------------------------------------------

export interface LitterView {
  litterPct: number | null;
  litterGrams: number | null;
  wasteFull: boolean;
  occupied: boolean;
  /** The drum is moving: anything but idle. */
  working: boolean;
  status: string | null;
  /** The deodorizer is spraying right now (camera boxes only). */
  spraying: boolean;
  /** The waste drawer is in; null where the box does not say. */
  binPresent: boolean | null;
  /**
   * When the box will clean on its own after the last visit (epoch ms), while
   * that is still ahead: auto clean on, the visit not yet cleaned up after.
   */
  cleansAt: number | null;
  usedTimes: number | null;
  lastClean: number | null;
  lastVisit: number | null;
  deodorizerDays: number | null;
  error: string | null;
}

export function litterView(device: PkDevice, states: StateMap): LitterView {
  const r = reader(device, states);
  const status = r.str('device_status');
  return {
    litterPct: clampPct(r.num('litter_percent')),
    litterGrams: r.num('litter_weight'),
    wasteFull: r.on('waste_bin'),
    occupied: r.on('pet_occupied'),
    working: status !== null && status !== 'idle',
    status,
    spraying: r.on('deodorization_running'),
    binPresent: r.str('waste_bin_present') === null ? null : r.on('waste_bin_present'),
    cleansAt: (() => {
      const visit = r.time('last_visit');
      const clean = r.time('last_clean');
      const delay = r.num('cleaning_delay');
      if (!r.on('auto_work') || visit === null || delay === null) return null;
      if (clean !== null && clean >= visit) return null;
      const at = visit + delay * 1000;
      return at > Date.now() ? at : null;
    })(),
    usedTimes: r.num('used_times'),
    lastClean: r.time('last_clean'),
    lastVisit: r.time('last_visit'),
    deodorizerDays: r.num('n60_spray_days') ?? r.num('n50_durability'),
    error: errorText(r.str('error')),
  };
}

// --- fountain ---------------------------------------------------------------

export interface FountainView {
  /** 0..100; the fountain reports only "low" or not, so this is coarse too. */
  waterPct: number;
  waterLow: boolean;
  running: boolean;
  drinking: boolean;
  filterPct: number | null;
  battery: number | null;
  drinksToday: number | null;
  lastDrink: number | null;
  mode: string | null;
  powered: boolean | null;
  /** The pump reports a breakdown. */
  fault: boolean;
  /** The filter is used up, or the cleaning countdown has run out. */
  careDue: boolean;
}

/** CTW3 keys are prefixed; the W5 family uses `w5_`, Wi-Fi fountains unprefixed. */
export function fountainView(device: PkDevice, states: StateMap): FountainView {
  const r = reader(device, states);
  const p = r.has('ctw3_running') ? 'ctw3_' : r.has('w5_running') ? 'w5_' : '';
  const pick = (...keys: string[]) => keys.find((k) => r.has(k)) ?? keys[0];
  const waterLow = r.on(pick(`${p}water_lack`, `${p}water_missing`, 'water_lack'));
  return {
    waterPct: waterLow ? 18 : 72,
    waterLow,
    running: r.on(pick(`${p}running`, 'pump_running')),
    drinking: r.on(pick(`${p}drinking`, 'pet_detected')),
    filterPct: clampPct(r.num(pick(`${p}filter`, 'filter_percent'))),
    battery: r.num(pick(`${p}battery`, 'battery')),
    drinksToday: r.num(pick(`${p}drinks_today`, 'drink_times')),
    lastDrink: r.time(pick(`${p}last_drink`, 'last_drink')),
    mode: r.str(`${p}mode`),
    powered: r.has(`${p}power`) ? r.on(`${p}power`) : null,
    fault: r.on(`${p}breakdown`),
    careDue: (() => {
      const filter = r.num(pick(`${p}filter`, 'filter_percent'));
      const clean = r.num(`${p}clean_days`);
      return (filter !== null && filter <= 0) || (clean !== null && clean <= 0);
    })(),
  };
}

/** The add-on reports "no error" as an empty string or a literal like "none". */
function errorText(s: string | null): string | null {
  if (!s) return null;
  return /^(none|no error|normal|ok|0)$/i.test(s.trim()) ? null : s;
}
