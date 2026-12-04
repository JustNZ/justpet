/**
 * Daily series from Home Assistant's recorder, for figures only HA keeps a
 * history of -- a fountain's drinks per day, a box's litter weight.
 *
 * `history/history_during_period` over the WebSocket, minimal and without
 * attributes, then cut into LOCAL days (like everything else in the app and
 * the add-on). `max` suits a counter that resets at midnight (drinks today);
 * `last` a level (litter weight).
 */
type WS = <T = unknown>(msg: Record<string, unknown>) => Promise<T>;

export interface DailyPoint {
  date: string;
  value: number | null;
}

function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export async function dailySeries(
  ws: WS,
  entityId: string,
  days: number,
  agg: 'max' | 'last',
): Promise<DailyPoint[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));

  const res = await ws<Record<string, { s: string; lu: number }[]>>({
    type: 'history/history_during_period',
    start_time: start.toISOString(),
    entity_ids: [entityId],
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
  const rows = res?.[entityId] ?? [];

  const byDay = new Map<string, number>();
  for (const row of rows) {
    const v = Number(row.s);
    if (!Number.isFinite(v)) continue;
    const day = isoDay(new Date(row.lu * 1000));
    const prev = byDay.get(day);
    byDay.set(day, agg === 'max' && prev !== undefined ? Math.max(prev, v) : v);
  }

  const out: DailyPoint[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = isoDay(d);
    out.push({ date: key, value: byDay.get(key) ?? null });
  }
  return out;
}
