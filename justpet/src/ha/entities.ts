/**
 * Entity states over `subscribe_entities`, Home Assistant's compressed state
 * stream (what its own frontend uses): an initial `a` (add) with every
 * subscribed entity, then `c` (change) diffs and `r` (remove) lists.
 */

export interface EntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  /** Epoch seconds. */
  last_changed: number;
  last_updated: number;
}

export type StateMap = Record<string, EntityState>;

interface CompressedState {
  s?: string;
  a?: Record<string, any>;
  lc?: number;
  lu?: number;
}

interface CompressedEvent {
  a?: Record<string, CompressedState>;
  c?: Record<string, { '+'?: CompressedState; '-'?: { a?: string[] } }>;
  r?: string[];
}

/** Applies one `subscribe_entities` event; returns a new map (or the same one if unchanged). */
export function applyEntityEvent(prev: StateMap, raw: unknown): StateMap {
  const ev = raw as CompressedEvent;
  const next: StateMap = { ...prev };

  if (ev.a) {
    for (const [id, s] of Object.entries(ev.a)) {
      const lc = s.lc ?? 0;
      next[id] = {
        entity_id: id,
        state: s.s ?? 'unknown',
        attributes: s.a ?? {},
        last_changed: lc,
        last_updated: s.lu ?? lc,
      };
    }
  }

  if (ev.c) {
    for (const [id, diff] of Object.entries(ev.c)) {
      const cur = next[id];
      if (!cur) continue;
      const upd: EntityState = { ...cur, attributes: { ...cur.attributes } };
      const plus = diff['+'];
      if (plus) {
        if (plus.s !== undefined) upd.state = plus.s;
        if (plus.a) Object.assign(upd.attributes, plus.a);
        if (plus.lc !== undefined) {
          upd.last_changed = plus.lc;
          upd.last_updated = plus.lc;
        }
        if (plus.lu !== undefined) upd.last_updated = plus.lu;
      }
      for (const k of diff['-']?.a ?? []) delete upd.attributes[k];
      next[id] = upd;
    }
  }

  for (const id of ev.r ?? []) delete next[id];
  return next;
}

export const domainOf = (entityId: string): string => entityId.split('.', 1)[0];

export const isUnavailable = (s: EntityState | undefined): boolean =>
  !s || s.state === 'unavailable';
