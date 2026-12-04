// Per-cat litter box activity: who went how often, how long, and how heavy.
//
// Fed by `/api/devices/{id}/litter-stats` (web/api/litter_stats.py). Used on a
// litter box's own page (every cat on that box) and on each pet's card (that
// cat, summed over every box it uses).

import { BASE, api, esc } from './core.js';
import { icon } from './icons.js';
import { t, getLang } from './i18n.js';

const CACHE = new Map(); // `${id}:${days}` -> { data, at }
const IN_FLIGHT = new Map();
const FRESH_MS = 15000;

function num(n, digits = 0) {
  return Number(n).toLocaleString(getLang(), {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

/** "4,26 kg" from grams. */
function kg(g, digits = 2) {
  return g == null ? '—' : `${num(g / 1000, digits)} kg`;
}

/** "45 Sek." / "1:20 Min." — the way people say how long a visit took. */
function duration(sec) {
  if (sec == null || !isFinite(sec)) return '—';
  const s = Math.round(sec);
  if (s < 60) return t('val.sec', s);
  return t('val.minSec', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
}

function ago(ts) {
  if (!ts) return '—';
  const d = new Date(ts * 1000),
    now = new Date();
  const clock = d.toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return clock;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `${t('val.yesterday')} ${clock}`;
  return d.toLocaleDateString(getLang(), { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Fetch (cached for a few seconds) one box's stats; resolves to the JSON. */
function fetchLitterStats(id, days) {
  const key = `${id}:${days}`;
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.data);
  if (IN_FLIGHT.has(key)) return IN_FLIGHT.get(key);
  const p = api(`devices/${encodeURIComponent(id)}/litter-stats?days=${days}`)
    .then(data => {
      if (!data.error) CACHE.set(key, { data, at: Date.now() });
      return data;
    })
    .finally(() => IN_FLIGHT.delete(key));
  IN_FLIGHT.set(key, p);
  return p;
}

function trendHtml(change) {
  if (change == null) return '';
  if (Math.abs(change) < 50) return `<span class="cat-trend flat">${esc(t('cats.stable'))}</span>`;
  const up = change > 0;
  return `<span class="cat-trend ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${esc(num(Math.abs(change)))} g</span>`;
}

// Visits per day as bars, the day's mean weight as a line over them. Both are
// scaled to their own range: a cat's weight moves by grams, not kilograms, and
// drawn from zero the line would be flat.
function chartHtml(days) {
  const w = 280,
    h = 64,
    n = days.length;
  const maxV = Math.max(1, ...days.map(d => d.visits));
  const step = w / n;
  const bw = Math.max(2, Math.min(18, step * 0.55));
  const bars = days
    .map((d, i) => {
      const bh = d.visits ? Math.max(3, (d.visits / maxV) * (h - 14)) : 0;
      const x = i * step + (step - bw) / 2;
      return `<rect x="${x.toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(4, bw / 2)}"><title>${esc(d.date)}: ${d.visits}×${d.weight ? ' · ' + esc(kg(d.weight)) : ''}</title></rect>`;
    })
    .join('');
  const ws = days.map((d, i) => [i, d.weight]).filter(([, v]) => v != null);
  let line = '';
  if (ws.length >= 2) {
    const lo = Math.min(...ws.map(([, v]) => v)),
      hi = Math.max(...ws.map(([, v]) => v));
    // At least 100 g of range, centred, so 10 g of noise does not swing the line.
    const span = Math.max(100, hi - lo),
      base = lo - (span - (hi - lo)) / 2;
    const pts = ws.map(([i, v]) => [i * step + step / 2, 6 + (h - 20) * (1 - (v - base) / span)]);
    line =
      `<polyline points="${pts.map(p => p.map(c => c.toFixed(1)).join(',')).join(' ')}"/>` +
      pts.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5"/>`).join('');
  }
  const first = days[0]?.date,
    last = days[n - 1]?.date;
  const lbl = s =>
    s
      ? new Date(s + 'T12:00:00').toLocaleDateString(getLang(), { day: 'numeric', month: 'short' })
      : '';
  return `<div class="cat-chart"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(t('cats.chartLabel'))}"><g class="bars">${bars}</g><g class="wline">${line}</g></svg>
    <div class="cat-chart-axis"><span>${esc(lbl(first))}</span><span class="cat-legend"><i class="b"></i>${esc(t('cats.visits'))}<i class="l"></i>${esc(t('cats.weight'))}</span><span>${esc(lbl(last))}</span></div></div>`;
}

function avatar(p) {
  return p.pet_photo_url
    ? `<img class="cat-ava" src="${BASE}${esc(p.pet_photo_url)}" alt="">`
    : `<span class="cat-ava">${icon('paw')}</span>`;
}

function catCardHtml(p, days) {
  const name = p.pet_id == null ? t('cats.unknown') : p.pet_name || t('cats.unnamed');
  return `<article class="cat-card${p.pet_id == null ? ' unknown' : ''}">
    <div class="cat-head">${avatar(p)}<div class="cat-who"><b>${esc(name)}</b><span>${esc(t('cats.lastVisit'))} ${esc(ago(p.last_visit))}</span></div>
      ${p.latest_weight != null ? `<div class="cat-weight"><strong>${esc(kg(p.latest_weight))}</strong>${trendHtml(p.weight_change)}</div>` : ''}</div>
    <div class="cat-facts">
      <div><strong>${p.visits_today}<small>×</small></strong><span>${esc(t('cats.today'))}</span></div>
      <div><strong>${esc(num(p.avg_per_day, 1))}<small>×</small></strong><span>${esc(t('cats.perDay'))}</span></div>
      <div><strong>${esc(duration(p.avg_duration_sec))}</strong><span>${esc(t('cats.avgDuration'))}</span></div>
    </div>
    ${chartHtml(p.days || [])}
    <p class="cat-foot">${esc(t('cats.inDays', { n: p.visits, d: days }))}${p.avg_weight != null ? ' · ' + esc(t('cats.avgWeight', kg(p.avg_weight))) : ''}</p>
  </article>`;
}

function rangeHtml(days, attrs) {
  return `<div class="seg cat-range" role="group">${[7, 30]
    .map(
      n =>
        `<button class="${n === days ? 'on' : ''}" data-action="cat-range" data-days="${n}" ${attrs}>${esc(t('cats.days', n))}</button>`,
    )
    .join('')}</div>`;
}

/** Every cat on one box. */
function litterStatsHtml(data, days) {
  if (!data) return `<p class="mut">${esc(t('device.loading'))}</p>`;
  if (data.error) return `<p class="mut">${esc(t('app.activityError'))}</p>`;
  const pets = data.pets || [];
  if (!pets.length) return `<p class="mut">${esc(t('cats.none', days))}</p>`;
  return `<div class="cat-grid">${pets.map(p => catCardHtml(p, days)).join('')}</div>`;
}

/** The health signs one pet's overview raises, as `[{key, text}]`.
 *  Every sign compares the cat with her own past (events/pet_health.py). */
function healthNotes(p) {
  const h = p.health || {};
  const a = h.alerts || {};
  const out = [];
  if (a.weight_loss)
    out.push({
      key: 'weight_loss',
      text: t('health.weightLoss', num(Math.abs(h.weight_change_pct), 1)),
    });
  if (a.no_visit) out.push({ key: 'no_visit', text: t('health.noVisit') });
  if (a.frequent_visits)
    out.push({
      key: 'frequent_visits',
      text: t('health.frequent', { n: h.visits_24h, usual: num(h.visits_per_day, 1) }),
    });
  if (a.soft_stool) out.push({ key: 'soft_stool', text: t('health.softStool', h.soft_stools_7d) });
  return out;
}

/** A pet card's strip, from `/api/pets/overview`: weight, litter, food, last. */
function petStripHtml(p) {
  const h = p.health || {};
  const today = p.today || {};
  const food =
    p.feeder_ids && p.feeder_ids.length
      ? `${today.meals}× · ${today.grams_estimated ? '~' : ''}${num(today.grams)} g`
      : '—';
  const change = h.weight_change_pct;
  const trend =
    change == null
      ? ''
      : Math.abs(change) < 1
        ? `<span class="cat-trend flat">${esc(t('cats.stable'))}</span>`
        : `<span class="cat-trend ${change > 0 ? 'up' : 'down'}">${change > 0 ? '▲' : '▼'} ${esc(num(Math.abs(change), 1))} %</span>`;
  const notes = healthNotes(p);
  return `<div class="cat-strip">
    <div><strong>${esc(kg(p.latest_weight))}</strong>${trend}<span>${esc(t('cats.weight'))}</span></div>
    <div><strong>${today.visits ?? 0}×</strong><span>${esc(t('cats.litterToday'))}</span></div>
    <div><strong>${esc(food)}</strong><span>${esc(t('cats.foodToday'))}</span></div>
    <div><strong>${esc(ago(h.last_visit))}</strong><span>${esc(t('cats.lastVisit'))}</span></div>
  </div>${notes.map(n => `<p class="cat-health" role="status">${icon('alert')}<span>${esc(n.text)}</span></p>`).join('')}`;
}

export { fetchLitterStats, litterStatsHtml, rangeHtml, petStripHtml, healthNotes, duration, kg };
