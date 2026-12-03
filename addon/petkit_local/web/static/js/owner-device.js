// Owner-facing composition of existing editors. Nodes are moved, never cloned:
// ids, focus guards, delegated commands and schedule working copies stay intact.
import { api, esc } from './core.js';
import { icon, ACTION_ICON } from './icons.js';
import { deviceArt, deviceKind } from './device-art.js';
import { tileHtml, problemText } from './home.js';
import { t, getLang } from './i18n.js';

const ACTIVITY = new Map();
const IN_FLIGHT = new Set();
const MAIN_ACTIONS = ['cleaning_start', 'maintenance_start', 'dump_litter', 'deodorize', 'feed'];
const READINGS = {
  litter: ['litter_percent', 'n50_durability', 'n60_spray_days', 'pet_weight', 'used_times'],
  feeder: [
    'food_low',
    'hopper_level',
    'hopper1_level',
    'hopper2_level',
    'next_meal',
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
    e.device_class === 'problem' &&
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
    <div><span>${esc(t(kind === 'litter' ? 'app.avgDuration' : 'app.lastMeal'))}</span><strong>${kind === 'litter' ? (average ?? '—') : esc(time)}${kind === 'litter' && average !== null ? '<small>s</small>' : ''}</strong></div></div>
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
  const readings = (READINGS[kind] || [])
    .map(k => entities.find(e => e.key === k && e.value != null))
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
    ${!accessory && ['litter', 'feeder'].includes(kind) ? `<section class="owner-section"><div class="owner-section-title"><h3>${esc(t('app.today'))}</h3><button class="link" data-action="goto-tab" data-tab="timeline">${esc(t('app.history'))}${icon('chevron')}</button></div><div class="owner-activity" data-device="${esc(id)}"></div></section>` : ''}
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
  if (!accessory && ['litter', 'feeder'].includes(kind)) updateActivity(id, kind);
}
export { composeOwnerDevice, activityHtml };
