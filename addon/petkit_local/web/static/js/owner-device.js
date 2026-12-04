// Owner-facing composition of existing editors. Nodes are moved, never cloned:
// ids, focus guards, delegated commands and schedule working copies stay intact.
import { IS_ADMIN, api, esc } from './core.js';
import { icon, ACTION_ICON } from './icons.js';
import { deviceArt, deviceKind } from './device-art.js';
import { tileHtml, problemText } from './home.js';
import { t, getLang } from './i18n.js';
import { onAction } from './delegate.js';
import { fetchLitterStats, litterStatsHtml, rangeHtml, duration } from './cat-stats.js';

const ACTIVITY = new Map();
const IN_FLIGHT = new Set();
const MAIN_ACTIONS = [
  'cleaning_start',
  'maintenance_start',
  'dump_litter',
  'deodorize',
  'feed',
  'call_pet',
  'food_replenished',
];
const READINGS = {
  litter: ['litter_percent', 'n50_durability', 'n60_spray_days'],
  feeder: [
    'food_low',
    'hopper_level',
    'hopper1_level',
    'hopper2_level',
    'next_meal',
    'device_next_meal',
    'food_lasts_until',
    'desiccant_days',
  ],
  fountain: [
    'water_lack',
    'filter_days',
    'filter_percent',
    'battery',
    'ctw3_filter',
    'ctw3_battery',
    'w5_filter',
  ],
  purifier: ['liquid', 'battery'],
};
function isProblem(e) {
  return (
    e.component === 'binary_sensor' &&
    // A feeder on its batteries has lost mains power (cf. home.py _ATTENTION_KEYS).
    (e.device_class === 'problem' || e.key === 'on_battery') &&
    [1, '1', true, 'ON'].includes(e.value)
  );
}
function activityHtml(data, kind) {
  if (!data || data.error)
    return `<p class="mut">${esc(t(data?.error ? 'app.activityError' : 'device.loading'))}</p>`;
  const sessions = (data.sessions || []).filter(s =>
    kind === 'litter' ? s.kind === 'visit' : s.event_kind === 'feeding',
  );
  const durations = sessions
    .map(s => Number(s.duration_sec))
    .filter(v => Number.isFinite(v) && v > 0);
  const average = durations.length
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : null;
  const last = [...sessions].sort((a, b) => (b.display_ts || b.ts) - (a.display_ts || a.ts))[0];
  const time = last
    ? new Date((last.display_ts || last.ts) * 1000).toLocaleTimeString(getLang(), {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
  return `<div class="daily-stats"><div><span>${esc(t(kind === 'litter' ? 'app.visits' : 'app.meals'))}</span><strong>${sessions.length}<small>${esc(t('app.times'))}</small></strong></div>
    <div><span>${esc(t(kind === 'litter' ? 'app.avgDuration' : 'app.lastMeal'))}</span><strong>${kind === 'litter' ? esc(duration(average)) : esc(time)}</strong></div></div>
    ${last ? `<div class="activity-last">${icon('history')}<span>${esc(last.pet_name || t('app.latestActivity'))}</span><time>${esc(time)}</time></div>` : `<p class="mut">${esc(t('app.noActivity'))}</p>`}`;
}
function updateActivity(id, kind) {
  const key = String(id);
  const cached = ACTIVITY.get(key);
  const target = document.querySelector(`.owner-activity[data-device="${CSS.escape(key)}"]`);
  if (target) target.innerHTML = activityHtml(cached?.data, kind);
  if (IN_FLIGHT.has(key) || (cached && Date.now() - cached.at < 15000)) return;
  IN_FLIGHT.add(key);
  api('timeline?device=' + encodeURIComponent(id))
    .then(data => {
      ACTIVITY.set(key, { data, at: Date.now() });
      const current = document.querySelector(`.owner-activity[data-device="${CSS.escape(key)}"]`);
      if (current) current.innerHTML = activityHtml(data, kind);
    })
    .finally(() => IN_FLIGHT.delete(key));
}
function composeOwnerDevice(
  body,
  d,
  { accessory = false, advancedOpen = false, settingsOpen = false, schedulesOpen = false } = {},
) {
  const kind = deviceKind(d.type || d.ble_type);
  const id = accessory ? d.petkit_id : d.id;
  const entities = d.entities || [];
  // `litter_level_known === false`: the box has never reported a level above
  // 0, so its 0 % is not a measurement (devices/consumables.py).
  const readings = (READINGS[kind] || [])
    .filter(k => !(k === 'litter_percent' && d.litter_level_known === false))
    .map(k => entities.find(e => e.key === k && e.value != null))
    // The D4's own next meal stands in only when we hold no plan of our own.
    .filter(
      (e, _i, all) =>
        e && !(e.key === 'device_next_meal' && all.some(x => x && x.key === 'next_meal')),
    )
    .filter(Boolean)
    .slice(0, 4);
  const problems = entities.filter(isProblem);
  const fault = entities.find(
    e => e.key === 'error' && typeof e.value === 'string' && e.value.trim(),
  );
  if (fault) problems.unshift(fault);
  const online = accessory ? d.parent_online && d.last_seen : d.online;
  const allNodes = [...body.children];
  const actions = body.querySelector('[data-owner="actions"]');
  const controls = body.querySelector('[data-owner="controls"]');
  const schedule = body.querySelector('.sched-card');
  const mainActions = actions
    ? [...actions.querySelectorAll('button')].filter(
        b => MAIN_ACTIONS.includes(b.dataset.key) || accessory,
      )
    : [];
  body.innerHTML = `<div class="owner-overview"><div class="product-stage"><span class="device-connection${online ? '' : ' offline'}"><i></i>${esc(t(online ? 'status.online' : 'status.offline'))}</span>${deviceArt(d.type || d.ble_type)}<span class="product-caption">${esc(d.model || (d.type || d.ble_type || '').toUpperCase())}</span></div>
    ${problems.length ? `<div class="owner-alert" role="status">${icon('alert')}<div>${problems.map(p => `<p>${esc(problemText(p))}</p>`).join('')}</div></div>` : ''}
    <div class="owner-readings">${readings.map(tileHtml).join('')}</div></div>
    <div class="owner-actionbar"></div>
    ${!accessory && kind === 'litter' ? catSection(id) : ''}
    ${!accessory && kind === 'feeder' ? `<section class="owner-section"><div class="owner-section-title"><h3>${esc(t('app.today'))}</h3><button class="link" data-action="goto-tab" data-tab="timeline">${esc(t('app.history'))}${icon('chevron')}</button></div><div class="owner-activity" data-device="${esc(id)}"></div></section>` : ''}
    <div class="owner-settings"></div><div class="owner-schedules"></div>
    <details class="owner-advanced" data-toggle="dev-sec" data-id="${esc(id)}" data-sec="ownerAdvanced" ${advancedOpen ? 'open' : ''}><summary>${icon('cpu')}<span>${esc(t('app.advanced'))}</span>${icon('chevron')}</summary><div class="owner-technical"></div></details>`;
  const bar = body.querySelector('.owner-actionbar');
  for (const button of mainActions) {
    button.classList.add('owner-action');
    const key = button.dataset.key;
    button.innerHTML = `${icon(ACTION_ICON[key] || (key === 'dump_litter' ? 'litter' : 'wrench'))}<span>${esc(t('action.' + key, undefined, button.textContent))}</span>`;
    button.disabled = !online;
    bar.appendChild(button);
  }
  if (!mainActions.length) bar.remove();
  if (actions && !actions.querySelector('button')) actions.remove();
  function editor(node, selector, title) {
    if (!node) return;
    const section = document.createElement('details');
    section.className = 'owner-editor';
    const key = selector === '.owner-settings' ? 'ownerSettings' : 'ownerSchedules';
    section.dataset.toggle = 'dev-sec';
    section.dataset.id = id;
    section.dataset.sec = key;
    section.open = key === 'ownerSettings' ? settingsOpen : schedulesOpen;
    section.innerHTML = `<summary>${icon(key === 'ownerSettings' ? 'settings' : 'history')}<span>${esc(title)}</span>${icon('chevron')}</summary>`;
    node.querySelector('h3')?.remove();
    section.appendChild(node);
    body.querySelector(selector).appendChild(section);
  }
  editor(controls, '.owner-settings', t('app.smartSettings'));
  editor(schedule, '.owner-schedules', t('app.schedules'));
  const technical = body.querySelector('.owner-technical');
  for (const node of allNodes) {
    if (
      node !== controls &&
      node !== schedule &&
      (node !== actions || node.querySelector('button'))
    )
      technical.appendChild(node);
  }
  // The technical tables are admin pages' material (raw entities, AI,
  // capabilities, delete); a household member's device page ends at the editors.
  if (!IS_ADMIN) body.querySelector('.owner-advanced')?.remove();
  if (!accessory && kind === 'feeder') updateActivity(id, kind);
  if (!accessory && kind === 'litter') updateCats(id);
}

// ---- per-cat activity on a litter box --------------------------------------
const CAT_DAYS = new Map(); // device id -> 7 | 30, kept across repaints
function catSection(id) {
  const days = CAT_DAYS.get(String(id)) || 7;
  return `<section class="owner-section owner-cats"><div class="owner-section-title"><h3>${esc(t('cats.title'))}</h3>${rangeHtml(days, `data-id="${esc(id)}"`)}</div><div class="cat-stats" data-device="${esc(id)}"></div><button class="link cat-history" data-action="goto-tab" data-tab="timeline">${esc(t('cats.allVisits'))}${icon('chevron')}</button></section>`;
}
const CAT_LAST = new Map(); // `${id}:${days}` -> last data, so a repaint never blanks the cards
function updateCats(id) {
  const key = String(id);
  const days = CAT_DAYS.get(key) || 7;
  const paint = data => {
    const box = document.querySelector(`.cat-stats[data-device="${CSS.escape(key)}"]`);
    if (box) box.innerHTML = litterStatsHtml(data, days);
  };
  paint(CAT_LAST.get(`${key}:${days}`));
  fetchLitterStats(id, days).then(data => {
    CAT_LAST.set(`${key}:${days}`, data);
    if ((CAT_DAYS.get(key) || 7) === days) paint(data);
  });
}
onAction('cat-range', el => {
  const id = el.dataset.id;
  CAT_DAYS.set(String(id), Number(el.dataset.days));
  el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el));
  updateCats(id);
});
export { composeOwnerDevice, activityHtml };
