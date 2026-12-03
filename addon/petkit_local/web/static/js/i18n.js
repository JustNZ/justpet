// The panel's language: English or German, chosen by the viewer.
//
// Only the owner-facing pages are translated (Home, and the navigation around
// it). The technical pages under "More" stay English on purpose: they quote
// firmware fields, log lines and protocol names that have no German, and a
// half-translated debug page is harder to search for than an English one.
//
// The choice is a per-browser convenience, so it lives in localStorage and the
// panel must work when that is unavailable (private window, blocked storage).
// Without a stored choice the browser's own language decides.

const STORE_KEY = 'pk.lang';
const LANGS = ['en', 'de'];

const STRINGS = {
  en: {
    'app.homeEyebrow': 'A little care, every day',
    'app.homeTitle': 'At home with your pets',
    'app.today': 'Today',
    'app.visits': 'Toilet visits',
    'app.meals': 'Feeding events',
    'app.times': 'times',
    'app.avgDuration': 'Average duration',
    'app.lastMeal': 'Latest activity',
    'app.latestActivity': 'Latest activity',
    'app.noActivity': 'No activity recorded today.',
    'app.activityError': 'Activity is currently unavailable.',
    'app.history': 'History',
    'app.smartSettings': 'Smart settings',
    'app.schedules': 'Schedules',
    'app.advanced': 'Advanced',
    'tile.food_low': 'Food supply',
    'tile.pet_weight': 'Pet weight',
    'tile.hopper_level': 'Hopper',
    'tile.hopper1_level': 'Hopper 1',
    'tile.hopper2_level': 'Hopper 2',
    'action.maintenance_start': 'Maintenance',
    'action.dump_litter': 'Empty litter',
    'app.deviceSubtitle': 'Everything your pet needs',
    'nav.home': 'Home',
    'device.back': 'Back to Home',
    'device.loading': 'Loading device…',
    'device.error': 'Cannot load device details.',
    'device.retry': 'Try again',
    'device.subtitle': 'Care at a glance',
    'device.missing': 'Device unavailable',
    'device.missing.sub':
      'This device is no longer registered. Return to Home to see your devices.',
    'nav.timeline': 'History',
    'nav.pets': 'Pets',
    'nav.more': 'More',
    'home.title': 'My pets',
    'home.empty': 'No devices connected yet.',
    'home.empty.cta': 'Set one up',
    'home.error': 'Cannot load devices',
    'home.lastVisit': 'Last visit',
    'home.visitsToday': n => (n === 1 ? '1 visit today' : `${n} visits today`),
    'home.noVisitToday': 'No visit today',
    'home.unknownPet': 'Unknown pet',
    'home.via': name => `via ${name}`,
    'home.sent': 'Sent',
    'home.failed': 'Failed',
    'home.problemCount': n => (n === 1 ? '1 problem' : `${n} problems`),
    'status.ready': 'Ready',
    'status.working': 'Working',
    'status.feeding': 'Feeding',
    'status.online': 'Online',
    'status.offline': 'Offline',
    'val.ok': 'Ok',
    'val.low': 'Low',
    'val.on': 'On',
    'val.off': 'Off',
    'val.yes': 'Yes',
    'val.no': 'No',
    'val.running': 'Running',
    'val.stopped': 'Stopped',
    'val.days': n => (n === 1 ? '1 day' : `${n} days`),
    'val.dueNow': 'Due now',
    'val.today': 'Today',
    'val.tomorrow': 'Tomorrow',
    'val.min': n => `${n} min`,
    'tile.litter_percent': 'Litter',
    'tile.n50_durability': 'N50 filter',
    'tile.n60_spray_days': 'N60 spray',
    'tile.used_times': 'Used today',
    'tile.food_lasts_until': 'Food lasts',
    'tile.next_meal': 'Next meal',
    'tile.desiccant_days': 'Desiccant',
    'tile.daily_plan_amount': 'Per day',
    'tile.water_lack': 'Water',
    'tile.filter_days': 'Filter',
    'tile.filter_percent': 'Filter',
    'tile.battery': 'Battery',
    'tile.liquid': 'Liquid',
    'tile.w5_water_missing': 'Water',
    'tile.w5_filter': 'Filter',
    'tile.w5_running': 'Pump',
    'tile.ctw3_water_lack': 'Water',
    'tile.ctw3_filter': 'Filter',
    'tile.ctw3_battery': 'Battery',
    'action.cleaning_start': 'Clean',
    'action.deodorize': 'Deodorize',
    'action.light': 'Light',
    'action.feed': 'Feed now',
    'problem.error': v => `Fault: ${v}`,
    'problem.waste_bin': 'Waste bin full',
    'problem.tray_full': 'Tray full',
    'problem.water_lack': 'Water low',
    'problem.replace_filter': 'Replace the filter',
    'problem.liquid_lack': 'Deodorizer liquid empty',
    'problem.food_low': 'Food low',
    'problem.meal_missed': 'A meal was missed',
    'problem.low_battery': 'Battery low',
    'problem.w5_water_missing': 'Water low',
    'problem.w5_filter_warn': 'Replace the filter',
    'problem.w5_breakdown': 'Fault',
    'problem.ctw3_water_lack': 'Water low',
    'problem.ctw3_filter_warn': 'Replace the filter',
    'problem.ctw3_breakdown': 'Fault',
    'problem.ctw3_low_battery': 'Battery low',
    'more.title': 'More',
    'more.devices': 'Devices',
    'more.devices.sub': 'Every value, control and setting',
    'more.provision': 'Provision',
    'more.provision.sub': 'Add a device over Bluetooth',
    'more.log': 'Log',
    'more.log.sub': 'Live traffic and device logs',
    'more.capture': 'Capture',
    'more.capture.sub': 'Recorded traffic',
    'more.patchers': 'Patchers',
    'more.patchers.sub': 'Firmware patches, SSH, local camera',
    'more.setup': 'Setup',
    'more.setup.sub': 'Settings, proxy mode, backup',
    'more.language': 'Language',
  },
  de: {
    'app.homeEyebrow': 'Jeden Tag gut versorgt',
    'app.homeTitle': 'Zuhause bei deinen Tieren',
    'app.today': 'Heute',
    'app.visits': 'Toilettengänge',
    'app.meals': 'Fütterungsereignisse',
    'app.times': 'mal',
    'app.avgDuration': 'Ø Dauer',
    'app.lastMeal': 'Letzte Aktivität',
    'app.latestActivity': 'Letzte Aktivität',
    'app.noActivity': 'Heute noch keine Aktivität aufgezeichnet.',
    'app.activityError': 'Aktivitäten sind gerade nicht verfügbar.',
    'app.history': 'Verlauf',
    'app.smartSettings': 'Smarte Einstellungen',
    'app.schedules': 'Zeitpläne',
    'app.advanced': 'Erweitert',
    'tile.food_low': 'Futtervorrat',
    'tile.pet_weight': 'Tiergewicht',
    'tile.hopper_level': 'Futtertank',
    'tile.hopper1_level': 'Futtertank 1',
    'tile.hopper2_level': 'Futtertank 2',
    'action.maintenance_start': 'Wartung',
    'action.dump_litter': 'Streu leeren',
    'app.deviceSubtitle': 'Alles für dein Tier',
    'nav.home': 'Start',
    'device.back': 'Zurück zur Startseite',
    'device.loading': 'Gerät wird geladen…',
    'device.error': 'Die Gerätedetails konnten nicht geladen werden.',
    'device.retry': 'Erneut versuchen',
    'device.subtitle': 'Alles im Blick',
    'device.missing': 'Gerät nicht verfügbar',
    'device.missing.sub':
      'Dieses Gerät ist nicht mehr registriert. Auf der Startseite findest du deine Geräte.',
    'nav.timeline': 'Verlauf',
    'nav.pets': 'Tiere',
    'nav.more': 'Mehr',
    'home.title': 'Meine Tiere',
    'home.empty': 'Noch keine Geräte verbunden.',
    'home.empty.cta': 'Gerät einrichten',
    'home.error': 'Geräte können nicht geladen werden',
    'home.lastVisit': 'Letzter Besuch',
    'home.visitsToday': n => (n === 1 ? '1 Besuch heute' : `${n} Besuche heute`),
    'home.noVisitToday': 'Heute noch kein Besuch',
    'home.unknownPet': 'Unbekanntes Tier',
    'home.via': name => `über ${name}`,
    'home.sent': 'Gesendet',
    'home.failed': 'Fehlgeschlagen',
    'home.problemCount': n => (n === 1 ? '1 Problem' : `${n} Probleme`),
    'status.ready': 'Bereit',
    'status.working': 'Arbeitet',
    'status.feeding': 'Füttert',
    'status.online': 'Online',
    'status.offline': 'Offline',
    'val.ok': 'Ok',
    'val.low': 'Niedrig',
    'val.on': 'An',
    'val.off': 'Aus',
    'val.yes': 'Ja',
    'val.no': 'Nein',
    'val.running': 'Läuft',
    'val.stopped': 'Aus',
    'val.days': n => (n === 1 ? '1 Tag' : `${n} Tage`),
    'val.dueNow': 'Fällig',
    'val.today': 'Heute',
    'val.tomorrow': 'Morgen',
    'val.min': n => `${n} Min.`,
    'tile.litter_percent': 'Streu',
    'tile.n50_durability': 'N50 Filter',
    'tile.n60_spray_days': 'N60 Spray',
    'tile.used_times': 'Benutzt',
    'tile.food_lasts_until': 'Futter reicht',
    'tile.next_meal': 'Nächste Mahlzeit',
    'tile.desiccant_days': 'Trockenmittel',
    'tile.daily_plan_amount': 'Pro Tag',
    'tile.water_lack': 'Wasser',
    'tile.filter_days': 'Filter',
    'tile.filter_percent': 'Filter',
    'tile.battery': 'Akku',
    'tile.liquid': 'Flüssigkeit',
    'tile.w5_water_missing': 'Wasser',
    'tile.w5_filter': 'Filter',
    'tile.w5_running': 'Pumpe',
    'tile.ctw3_water_lack': 'Wasser',
    'tile.ctw3_filter': 'Filter',
    'tile.ctw3_battery': 'Akku',
    'action.cleaning_start': 'Reinigen',
    'action.deodorize': 'Duft',
    'action.light': 'Licht',
    'action.feed': 'Jetzt füttern',
    'problem.error': v => `Fehler: ${v}`,
    'problem.waste_bin': 'Abfallbehälter voll',
    'problem.tray_full': 'Schale voll',
    'problem.water_lack': 'Wasser leer',
    'problem.replace_filter': 'Filter tauschen',
    'problem.liquid_lack': 'Duftflüssigkeit leer',
    'problem.food_low': 'Futter niedrig',
    'problem.meal_missed': 'Mahlzeit verpasst',
    'problem.low_battery': 'Akku schwach',
    'problem.w5_water_missing': 'Wasser leer',
    'problem.w5_filter_warn': 'Filter tauschen',
    'problem.w5_breakdown': 'Störung',
    'problem.ctw3_water_lack': 'Wasser leer',
    'problem.ctw3_filter_warn': 'Filter tauschen',
    'problem.ctw3_breakdown': 'Störung',
    'problem.ctw3_low_battery': 'Akku schwach',
    'more.title': 'Mehr',
    'more.devices': 'Geräte',
    'more.devices.sub': 'Alle Werte, Schalter und Einstellungen',
    'more.provision': 'Einrichten',
    'more.provision.sub': 'Gerät per Bluetooth hinzufügen',
    'more.log': 'Log',
    'more.log.sub': 'Live-Verkehr und Geräte-Logs',
    'more.capture': 'Mitschnitt',
    'more.capture.sub': 'Aufgezeichneter Verkehr',
    'more.patchers': 'Patcher',
    'more.patchers.sub': 'Firmware-Patches, SSH, lokale Kamera',
    'more.setup': 'Einstellungen',
    'more.setup.sub': 'Einstellungen, Proxy-Modus, Backup',
    'more.language': 'Sprache',
  },
};

function storedLang() {
  try {
    const v = localStorage.getItem(STORE_KEY);
    if (LANGS.includes(v)) return v;
  } catch (_) {}
  return null;
}

let LANG =
  storedLang() || ((navigator.language || '').toLowerCase().startsWith('de') ? 'de' : 'en');

const getLang = () => LANG;

const listeners = [];
const onLangChange = fn => listeners.push(fn);

function setLang(lang) {
  if (!LANGS.includes(lang) || lang === LANG) return;
  LANG = lang;
  try {
    localStorage.setItem(STORE_KEY, lang);
  } catch (_) {}
  applyStatic();
  listeners.forEach(fn => fn(lang));
}

//: `t('key')`, or `t('key', arg)` for an entry that is a function. A missing
//: key falls back to English, then to `fallback`, so a new entity never shows
//: a raw key to someone.
function t(key, arg, fallback) {
  const v = STRINGS[LANG][key] ?? STRINGS.en[key];
  if (v === undefined) return fallback !== undefined ? fallback : key;
  return typeof v === 'function' ? v(arg) : v;
}

const has = key => key in STRINGS[LANG] || key in STRINGS.en;

//: Upper-cases the first letter of a value meant for display: "ok" -> "Ok".
const cap = s => {
  const str = s == null ? '' : String(s);
  return str ? str.charAt(0).toLocaleUpperCase(LANG) + str.slice(1) : str;
};

//: Elements carrying `data-i18n="key"` get their text from the table. Text
//: only, never markup -- these are static labels.
function applyStatic() {
  document.documentElement.lang = LANG;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-lang]').forEach(el => {
    el.classList.toggle('on', el.dataset.lang === LANG);
    el.setAttribute('aria-pressed', el.dataset.lang === LANG ? 'true' : 'false');
  });
}

export { t, has, cap, getLang, setLang, onLangChange, applyStatic };
