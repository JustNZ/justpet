// The Home tab: one card per device, the way an owner looks at it.
//
// What is on a card is chosen server-side (`web/api/home.py`) from the same
// resolved entity values the device panel and Home Assistant show; this file
// only lays it out and words it. Tapping a card opens its own device page.

import { BASE, IS_ADMIN, api, esc, toast } from './core.js';
import { onAction } from './delegate.js';
import { icon, KIND_ICON, ACTION_ICON } from './icons.js';
import { t, has, cap, getLang, onLangChange } from './i18n.js';
import { deviceArt } from './device-art.js';
import { thumbUrl } from './media.js';
import { healthNotes, kg } from './cat-stats.js';

//: How long a pressed quick-action stays disabled, against double presses.
const REENABLE_MS = 1500;

let LAST = null; // { home, visits } from the last load, for a language switch

const isOn = v =>
  !(v === null || v === undefined || v === 0 || v === '0' || v === false || v === '');

function num(n, digits = 0) {
  return Number(n).toLocaleString(getLang(), {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

// Whole days from now until an ISO timestamp, never negative.
function daysUntil(v) {
  const ms = Date.parse(v);
  if (!isFinite(ms)) return null;
  return Math.max(0, Math.floor((ms - Date.now()) / 86400000));
}

function clock(ms) {
  return new Date(ms).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
}

// "17:00", "Tomorrow 08:00" or "Fri 08:00".
function whenText(v) {
  const ms = Date.parse(v);
  if (!isFinite(ms)) return cap(v);
  const d = new Date(ms),
    now = new Date();
  const dayDiff = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()) -
      new Date(now.getFullYear(), now.getMonth(), now.getDate())) /
      86400000,
  );
  if (dayDiff === 0) return clock(ms);
  if (dayDiff === 1) return `${t('val.tomorrow')} ${clock(ms)}`;
  return `${cap(d.toLocaleDateString(getLang(), { weekday: 'short' }))} ${clock(ms)}`;
}

//: Binary sensors whose ON means "something is low or missing".
const LACK_KEYS = new Set([
  'water_lack',
  'w5_water_missing',
  'ctw3_water_lack',
  'liquid_lack',
  'food_low',
]);
//: Binary sensors whose ON means "running".
const RUN_KEYS = new Set(['w5_running', 'ctw3_running']);

// One tile value as plain text, plus whether it deserves the warning colour.
function tileValue(e) {
  const v = e.value;
  if (e.component === 'binary_sensor') {
    if (LACK_KEYS.has(e.key)) return isOn(v) ? [t('val.low'), true] : [t('val.enough'), false];
    if (RUN_KEYS.has(e.key)) return [isOn(v) ? t('val.running') : t('val.stopped'), false];
    return [isOn(v) ? t('val.on') : t('val.off'), false];
  }
  if (e.device_class === 'timestamp') {
    if (e.key === 'food_lasts_until') {
      const d = daysUntil(v);
      return d === null ? [cap(v), false] : ['~' + t('val.days', d), d <= 2];
    }
    return [whenText(v), false];
  }
  if (e.options && e.options.length) {
    const vals = e.option_values && e.option_values.length ? e.option_values : e.options;
    const i = vals.findIndex(x => String(x) === String(v));
    if (i >= 0) return [cap(e.options[i]), false];
  }
  if (e.unit === 'days') {
    const d = Math.round(Number(v));
    if (!isFinite(d)) return [cap(v), false];
    return [d <= 0 ? t('val.dueNow') : t('val.days', d), d <= 3];
  }
  if (e.unit === '%') {
    const n = Number(v);
    return [`${num(n)} %`, isFinite(n) && n <= 20];
  }
  if (e.key === 'pet_weight' && e.unit === 'g' && Number.isFinite(Number(v)))
    return [num(Number(v) / 1000, 1) + ' kg', false];
  if (typeof v === 'number')
    return [num(v, Number.isInteger(v) ? 0 : 1) + (e.unit ? ' ' + e.unit : ''), false];
  if (typeof v === 'boolean') return [v ? t('val.yes') : t('val.no'), false];
  return [cap(v) + (e.unit ? ' ' + e.unit : ''), false];
}

function tileHtml(e) {
  const [text, warn] = tileValue(e);
  const label = t('tile.' + e.key, undefined, e.name);
  const bar =
    e.unit === '%' && isFinite(Number(e.value))
      ? `<div class="hm-bar"><i style="width:${Math.max(0, Math.min(100, Number(e.value)))}%"></i></div>`
      : '';
  return `<div class="hm-tile"><div class="hm-v${warn ? ' warn' : ''}">${esc(text)}</div><div class="hm-l">${esc(label)}</div>${bar}</div>`;
}

// A feeder's first tile: what it has given today, from the recorded meals.
function todayTileHtml(today) {
  const n = (today && today.meals) || 0;
  const text = n ? `${n}× · ${today.estimated ? '~' : ''}${num(today.grams)} g` : '0×';
  const last =
    today && today.last
      ? `<div class="hm-l2">${esc(t('home.lastMeal', clock(today.last * 1000)))}</div>`
      : '';
  return `<div class="hm-tile"><div class="hm-v">${esc(text)}</div><div class="hm-l">${esc(t('cats.foodToday'))}</div>${last}</div>`;
}

function problemText(p) {
  if (p.key === 'error') return t('problem.error', cap(p.value));
  return has('problem.' + p.key) ? t('problem.' + p.key) : cap(p.name);
}

function visitHtml(visits) {
  if (!visits || !visits.count)
    return `<div class="hm-visit mut">${esc(t('home.noVisitToday'))}</div>`;
  const v = visits.last;
  const parts = [`<b>${esc(v.pet_name || t('home.unknownPet'))}</b>`];
  if (v.weight) parts.push(esc(num(v.weight / 1000, 1) + ' kg'));
  if (v.duration_sec) parts.push(esc(t('val.min', Math.max(1, Math.round(v.duration_sec / 60)))));
  const shot = v.media && (v.media.snapshot_url || v.media.poster_url);
  const img = shot
    ? `<img class="hm-thumb hide-on-error" src="${esc(thumbUrl(shot))}" alt="">`
    : `<div class="hm-thumb">${icon('paw')}</div>`;
  const when = clock((v.display_ts || v.ts) * 1000);
  // Who went how often today: the question an owner opens the card for.
  const cats = Object.entries(visits.byPet || {})
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `<span class="hm-cat">${esc(name)} <b>${n}×</b></span>`)
    .join('');
  return `<div class="hm-visit">${img}<div>${parts.join(' · ')}<div class="mut">${esc(when)} · ${esc(
    t('home.visitsToday', visits.count),
  )}</div></div></div>${cats ? `<div class="hm-cats">${cats}</div>` : ''}`;
}

function cardHtml(d, visits) {
  const status = `<span class="hm-status ${esc(d.status)}"><i></i>${esc(t('status.' + d.status, undefined, cap(d.status)))}</span>`;
  const sub = [d.named ? d.model : '', d.parent_name ? t('home.via', d.parent_name) : '']
    .filter(Boolean)
    .join(' · ');
  const actions = d.actions.length
    ? `<div class="hm-acts">${d.actions
        .map(
          (a, i) =>
            `<button class="hm-btn${i === 0 ? ' primary' : ''}" data-action="home-cmd" data-id="${esc(d.id)}" data-key="${esc(a.key)}"${
              d.online ? '' : ' disabled'
            }>${icon(ACTION_ICON[a.key] || 'sparkles')}<span>${esc(t('action.' + a.key, undefined, a.name))}</span></button>`,
        )
        .join('')}</div>`
    : '';
  const kindIcon = icon(KIND_ICON[d.kind] || 'cpu');
  const tiles =
    d.kind === 'feeder' && d.today
      ? todayTileHtml(d.today) + d.tiles.slice(0, 2).map(tileHtml).join('')
      : d.tiles.map(tileHtml).join('');
  return `<article class="hm-card kind-${esc(d.kind)}${d.online ? '' : ' offline'}" data-action="home-open" data-id="${esc(d.id)}" data-ble="${d.ble ? 1 : 0}">
    <div class="hm-top"><div class="hm-ico">${kindIcon}</div>
      <div class="hm-name"><a class="hm-n" href="#${d.ble ? 'accessory' : 'device'}/${esc(d.id)}">${esc(d.name)}</a>${sub ? `<div class="hm-sub">${esc(sub)}</div>` : ''}</div>
      ${status}</div>
    <div class="hm-product">${deviceArt(d.type)}</div>
    ${tiles ? `<div class="hm-tiles">${tiles}</div>` : ''}
    ${actions}
    ${d.kind === 'litter' ? visitHtml(visits) : ''}
  </article>`;
}

// The household first: one chip per pet with her day at a glance. Opens Pets.
function petsHtml(pets) {
  if (!pets.length) return '';
  const chip = p => {
    const today = p.today || {};
    const notes = healthNotes(p);
    const ava = p.photo_url ? `<img src="${BASE}${esc(p.photo_url)}" alt="">` : icon('paw');
    const food =
      p.feeder_ids && p.feeder_ids.length ? ` · ${esc(t('home.petFood', today.meals || 0))}` : '';
    return `<button class="hm-pet${notes.length ? ' attention' : ''}" data-action="goto-tab" data-tab="pets">
      <span class="hm-pet-ava">${ava}${notes.length ? '<i class="hm-pet-dot"></i>' : ''}</span>
      <span class="hm-pet-txt"><b>${esc(p.name)}</b><span>${esc(p.latest_weight != null ? kg(p.latest_weight, 1) : '—')}</span>
      <span class="mut">${esc(t('home.petLitter', today.visits || 0))}${food}</span></span></button>`;
  };
  return `<section class="hm-pets" aria-label="${esc(t('home.yourPets'))}"><h3>${esc(t('home.yourPets'))}</h3><div class="hm-pet-row">${pets.map(chip).join('')}</div></section>`;
}

//: Card order: the box with the most to say first, then what is used daily.
const KIND_ORDER = { litter: 0, feeder: 1, fountain: 2, purifier: 3 };

// Per litter box: how many visits today, and the latest one.
function visitsByDevice(timeline) {
  const out = {};
  for (const s of (timeline && timeline.sessions) || []) {
    if (s.kind !== 'visit') continue;
    const o = (out[s.device_id] = out[s.device_id] || { count: 0, last: null, byPet: {} });
    o.count++;
    const who = s.pet_name || t('cats.unknown');
    o.byPet[who] = (o.byPet[who] || 0) + 1;
    if (!o.last || (s.display_ts || s.ts) > (o.last.display_ts || o.last.ts)) o.last = s;
  }
  return out;
}

function render() {
  const box = document.getElementById('homeView');
  if (!box || !LAST) return;
  const { home, visits } = LAST;
  if (home.error) {
    box.innerHTML = `<div class="empty"><div class="big">${icon('alert')}</div><b>${esc(t('home.error'))}</b><p class="mut">${esc(home.error)}</p></div>`;
    return;
  }
  const devices = home.devices || [];
  // Adding a device is Setup's job, an admin page (web/roles.py).
  const add = IS_ADMIN
    ? `<button class="app-add" data-action="goto-tab" data-tab="provision"><span aria-hidden="true">+</span><span class="app-add-l">${esc(t('home.addDevice'))}</span></button>`
    : '';
  let html = `<div class="home-heading"><div><p class="app-eyebrow">${esc(t('app.homeEyebrow'))}</p><h2 class="hm-title">${esc(t('app.homeTitle'))}</h2></div>${add}</div>`;
  if (!devices.length) {
    html += `<div class="empty"><div class="big">${icon('paw')}</div><b>${esc(t('home.empty'))}</b>
      <p><a data-action="goto-tab" data-tab="provision">${esc(t('home.empty.cta'))}</a></p></div>`;
    box.innerHTML = html;
    return;
  }
  const problems = devices.flatMap(d => d.problems.map(p => ({ d, p })));
  // A cat's health signs sit with the device problems: both are "look at
  // this", and a separate box would make Home louder, not clearer.
  const petNotes = (LAST.pets || []).flatMap(p => healthNotes(p).map(n => ({ p, n })));
  if (problems.length || petNotes.length) {
    html += `<div class="hm-alert" role="status">${icon('alert')}<div>${problems
      .map(
        ({ d, p }) =>
          `<div class="hm-alert-row" data-action="home-open" data-id="${esc(d.id)}" data-ble="${d.ble ? 1 : 0}"><b>${esc(d.name)}:</b> ${esc(problemText(p))}</div>`,
      )
      .join('')}${petNotes
      .map(
        ({ p, n }) =>
          `<div class="hm-alert-row" data-action="goto-tab" data-tab="pets"><b>${esc(p.name)}:</b> ${esc(n.text)}</div>`,
      )
      .join('')}</div></div>`;
  }
  html += petsHtml(LAST.pets || []);
  const ordered = devices
    .map((d, i) => [d, i])
    .sort(([a, i], [b, j]) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || i - j)
    .map(([d]) => d);
  html += `<div class="hm-grid">${ordered.map(d => cardHtml(d, visits[d.id])).join('')}</div>`;
  box.innerHTML = html;
}

async function loadHome() {
  const [home, timeline, overview] = await Promise.all([
    api('home'),
    api('timeline?filter=toileting'),
    api('pets/overview').catch(() => null),
  ]);
  LAST = {
    home,
    visits: visitsByDevice(timeline.error ? null : timeline),
    pets: overview && !overview.error ? overview.pets : [],
  };
  render();
}

let _homeT = null;
// Throttled, not debounced: every WebSocket frame calls this, and a busy device
// sends them faster than any debounce window, which would starve the refresh.
// Skipped while Home is hidden: the tab repaints on the way back.
function scheduleHome() {
  if (_homeT) return;
  _homeT = setTimeout(() => {
    _homeT = null;
    const tab = document.getElementById('tab-home');
    if (tab && !tab.classList.contains('hidden')) loadHome();
  }, 2000);
}

onLangChange(render);

onAction('home-cmd', async el => {
  el.disabled = true;
  const r = await api('devices/' + el.dataset.id + '/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: el.dataset.key }),
  });
  toast(r && r.ok ? t('home.sent') : t('home.failed') + (r && r.error ? ': ' + r.error : ''));
  setTimeout(() => {
    el.disabled = false;
    scheduleHome();
  }, REENABLE_MS);
});

export { loadHome, scheduleHome, tileHtml, problemText };
