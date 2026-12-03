import { onAction } from './delegate.js';
import { loadDevices, devPanel } from './devices.js';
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
import { esc } from './core.js';

// Four tabs in the bar -- Home, History, Pets, More -- and the technical pages
// behind More. Those keep their own sections and loaders; they are simply no
// longer in the bar, so the bar highlights More while one of them is open.
const TABS = [
  'home',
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
const PRIMARY = { home: 'home', timeline: 'timeline', pets: 'pets' };

const LOADERS = {
  home: loadHome,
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
  box.innerHTML = `<h2 class="hm-title">${esc(t('more.title'))}</h2>
    <div class="more-list">${MORE.map(
      ([tab, ic]) => `<button class="more-row" data-action="goto-tab" data-tab="${tab}">
        <span class="more-ico">${icon(ic)}</span>
        <span class="more-txt"><b>${esc(t('more.' + tab))}</b><span>${esc(t('more.' + tab + '.sub'))}</span></span>
        ${icon('chevron', 'more-chev')}</button>`,
    ).join('')}</div>
    <div class="more-lang"><span>${esc(t('more.language'))}</span>
      <span class="seg"><button data-action="set-lang" data-lang="de">Deutsch</button><button data-action="set-lang" data-lang="en">English</button></span></div>`;
  applyStatic();
}

let CURRENT = 'home';

function showTab(tab) {
  if (!TABS.includes(tab)) return;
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
    history.replaceState(null, '', '#' + tab);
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
});

// A Home card opens that device's full panel, scrolled to and expanded.
onAction('home-open', async el => {
  const id = el.dataset.id;
  await showTab('devices');
  const key = (el.dataset.ble === '1' ? 'a' : 'd') + id;
  const panel =
    document.querySelector(`[data-panel-key="${CSS.escape(key)}"]`) || devPanel(Number(id));
  if (panel) {
    panel.open = true;
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});

applyStatic();
{
  const start = (location.hash || '').slice(1);
  if (start && start !== 'home' && TABS.includes(start)) showTab(start);
}

export { showTab };
