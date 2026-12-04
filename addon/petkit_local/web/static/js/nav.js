import { onAction } from './delegate.js';
import { loadDevices, setDevicePage } from './devices.js';
import { loadDeviceLogs } from './log.js';
import { loadCapture } from './capture.js';
import { loadPatchers } from './patchers.js';
import { loadSetup } from './setup.js';
import { loadProvision } from './provision.js';
import { loadTimeline } from './timeline.js';
import { loadPets } from './pets.js';
import { loadHome } from './home.js';
import { icon } from './icons.js';
import { t, setLang, applyStatic, onLangChange } from './i18n.js';
import { esc, IS_ADMIN } from './core.js';

// Four tabs in the bar -- Home, History, Pets, More -- and the technical pages
// behind More. Those keep their own sections and loaders; they are simply no
// longer in the bar, so the bar highlights More while one of them is open.
const ALL_TABS = [
  'home',
  'device',
  'timeline',
  'pets',
  'more',
  'devices',
  'provision',
  'log',
  'capture',
  'patchers',
  'setup',
];
// A household member gets the owner pages; the technical ones are admin routes
// on the server (web/roles.py), so they would only show errors.
const TABS = IS_ADMIN ? ALL_TABS : ALL_TABS.slice(0, 5);
const PRIMARY = { device: 'home', home: 'home', timeline: 'timeline', pets: 'pets' };

const LOADERS = {
  home: loadHome,
  device: loadDevices,
  devices: loadDevices,
  log: loadDeviceLogs,
  capture: loadCapture,
  patchers: loadPatchers,
  setup: loadSetup,
  provision: loadProvision,
  timeline: loadTimeline,
  pets: loadPets,
};

//: The More page: one row per technical tab, in the order they are needed.
const MORE = [
  ['devices', 'cpu'],
  ['provision', 'bluetooth'],
  ['log', 'log'],
  ['capture', 'radio'],
  ['patchers', 'wrench'],
  ['setup', 'settings'],
];

function renderMore() {
  const box = document.getElementById('moreView');
  if (!box) return;
  const rows = items =>
    items
      .map(
        ([tab, ic]) => `<button class="more-row" data-action="goto-tab" data-tab="${tab}">
      <span class="more-ico">${icon(ic)}</span><span class="more-txt"><b>${esc(t('more.' + tab))}</b><span>${esc(t('more.' + tab + '.sub'))}</span></span>${icon('chevron', 'more-chev')}</button>`,
      )
      .join('');
  box.innerHTML = `<div class="app-page-head"><p class="app-eyebrow">${esc(t('page.more.eyebrow'))}</p><h2 class="hm-title">${esc(t('more.title'))}</h2><p class="app-page-sub">${esc(t('page.more.sub'))}</p></div>
    ${IS_ADMIN ? '' : `<p class="more-note">${icon('settings')}<span>${esc(t('more.adminNote'))}</span></p>`}
    <div class="more-grid${IS_ADMIN ? '' : ' hidden'}"><section class="more-group"><h3>${esc(t('page.more.devices'))}</h3><div class="more-list">${rows(MORE.filter(([tab]) => ['devices', 'provision'].includes(tab)))}</div></section>
    <section class="more-group"><h3>${esc(t('page.more.system'))}</h3><div class="more-list">${rows(MORE.filter(([tab]) => !['devices', 'provision'].includes(tab)))}</div></section></div>
    <div class="more-lang"><span>${esc(t('more.language'))}</span>
      <span class="seg"><button data-action="set-lang" data-lang="de">Deutsch</button><button data-action="set-lang" data-lang="en">English</button></span></div>`;
  applyStatic();
}

let CURRENT = 'home';

function showTab(tab, { push = false, hash = tab } = {}) {
  if (!TABS.includes(tab)) return;
  if (tab !== 'device') setDevicePage(null);
  CURRENT = tab;
  const primary = PRIMARY[tab] || 'more';
  document.querySelectorAll('nav [data-tab]').forEach(b => {
    const on = b.dataset.tab === primary;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  TABS.forEach(x => {
    const sec = document.getElementById('tab-' + x);
    if (sec) sec.classList.toggle('hidden', x !== tab);
  });
  // In the address, so a reload or a bookmark comes back to the same page.
  try {
    history[push ? 'pushState' : 'replaceState'](null, '', '#' + hash);
  } catch (_) {}
  if (tab === 'more') renderMore();
  // Every tab repaints on entry: refreshes are skipped while a tab is hidden,
  // so coming back has to load rather than wait for the next tick.
  const load = LOADERS[tab];
  window.scrollTo(0, 0);
  return load ? load() : Promise.resolve();
}

document.querySelectorAll('nav [data-tab]').forEach(b => {
  b.insertAdjacentHTML('afterbegin', icon(b.dataset.icon));
  b.addEventListener('click', () => showTab(b.dataset.tab));
});
onAction('goto-tab', el => showTab(el.dataset.tab));
onAction('set-lang', el => setLang(el.dataset.lang));
onLangChange(() => {
  if (CURRENT === 'more') renderMore();
  if (CURRENT === 'device') loadDevices();
});

// A distinct hash for WiFi devices and BLE accessories prevents id collisions.
function parseDeviceRoute(hash) {
  const m = /^(device|accessory)\/([1-9]\d*)$/.exec(hash);
  return m ? { key: (m[1] === 'accessory' ? 'a' : 'd') + m[2], hash } : null;
}
function showDevice(route, push = false) {
  setDevicePage(route.key);
  return showTab('device', { hash: route.hash, push });
}
onAction('home-open', (el, ev) => {
  ev.preventDefault();
  const route = parseDeviceRoute(
    (el.dataset.ble === '1' ? 'accessory/' : 'device/') + el.dataset.id,
  );
  if (route) showDevice(route, true);
});
function restoreRoute() {
  const hash = (location.hash || '').slice(1);
  const route = parseDeviceRoute(hash);
  if (route) return showDevice(route);
  return showTab(TABS.includes(hash) && hash !== 'device' ? hash : 'home');
}
window.addEventListener('hashchange', restoreRoute);
applyStatic();
if (location.hash) restoreRoute();

export { showTab, parseDeviceRoute };
