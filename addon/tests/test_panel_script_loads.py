"""The panel's JavaScript must at least *evaluate* without throwing.

`node --check` parses; it does not run, so it cannot see a temporal-dead-zone
error. That distinction is not academic: registering a handler above the
`const onAction = ...` that defines it threw `Cannot access 'onAction' before
initialization` at load, which aborts the whole script — every tab, not just
the broken feature — while the file parsed perfectly and every Python test
passed. The panel was simply blank.

So this imports `static/js/main.js` against a DOM stub just big enough to reach
the end of its bootstrap. It is deliberately NOT a DOM test: nothing here
asserts what the page renders. It answers one question — does the panel survive
being loaded — because that is the failure that takes everything with it.

Importing the real entry point rather than reading one file also makes this the
check on the module graph: a typo in a relative path is `ERR_MODULE_NOT_FOUND`
here, and a name a module forgot to export is `SyntaxError`, both of which are
just as total as the dead-zone error above.
"""
import shutil
import subprocess
from pathlib import Path

import pytest

JS_DIR = Path(__file__).resolve().parent.parent / "petkit_local" / "web" / "static" / "js"
MAIN_JS = JS_DIR / "main.js"
PROVISION_JS = JS_DIR / "provision.js"

#: Everything the panel touches at load: the delegation listeners, the nav
#: wiring, `localStorage`, and the first `fetch` its bootstrap fires.
DOM_STUB = """
const noop = () => {};
const el = () => new Proxy({
  style: {setProperty: noop, removeProperty: noop}, dataset: {},
  classList: {add: noop, remove: noop, toggle: noop, contains: () => false},
  children: [], appendChild: noop, remove: noop, removeChild: noop,
  addEventListener: noop, setAttribute: noop, getAttribute: () => null,
  querySelector: () => null, querySelectorAll: () => [],
  closest: () => null, getBoundingClientRect: () => ({left: 0, bottom: 0}),
  offsetWidth: 0, textContent: '', innerHTML: '', value: '', checked: false,
  focus: noop, click: noop, isConnected: true,
}, {get: (t, k) => (k in t ? t[k] : noop), set: () => true});

globalThis.document = {
  addEventListener: noop, createElement: el, body: el(),
  getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [],
  documentElement: el(),
};
globalThis.window = {
  addEventListener: noop, innerWidth: 1280, scrollX: 0, scrollY: 0,
  matchMedia: () => ({matches: false, addEventListener: noop}),
};
globalThis.location = {pathname: '/', href: 'http://x/'};
globalThis.localStorage = {getItem: () => null, setItem: noop, removeItem: noop};
globalThis.fetch = () => Promise.resolve({json: () => Promise.resolve({}), ok: true});
// Node 21 turned `navigator` into a read-only accessor on globalThis, so a
// plain assignment throws `Cannot set property navigator` and takes this whole
// harness down before the panel is even imported. That is a difference between
// Node versions, not between environments: it passed on a local Node 20 and
// failed on CI's Node 22. defineProperty covers both, and the catch covers a
// future version that makes it non-configurable too — the panel only reads
// `navigator.clipboard`, and undefined is the right answer for it here.
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: {...globalThis.navigator, language: 'en-GB', userAgent: 'node'},
    configurable: true,
    writable: true,
  });
} catch {
  /* whatever Node already provides is good enough */
}
globalThis.EventSource = class { constructor() {} addEventListener() {} close() {} };
globalThis.WebSocket = class { constructor() {} addEventListener() {} send() {} close() {} };
globalThis.requestAnimationFrame = noop;
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.Intl = Intl;

process.on('unhandledRejection', () => {});   // network calls we stubbed away
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_panel_script_survives_being_loaded(tmp_path):
    harness = tmp_path / "harness.mjs"
    # A DYNAMIC import, because a static one is hoisted above the stub and the
    # first module to evaluate would find no `document`.
    harness.write_text(DOM_STUB + f"await import({MAIN_JS.as_uri()!r});\n" + "console.log('LOADED');\n")
    r = subprocess.run(["node", str(harness)], capture_output=True, text=True, timeout=60)
    assert "LOADED" in r.stdout, (
        "the panel threw while loading, which blanks every tab:\n" f"{r.stderr.strip()[:2000]}"
    )


#: Run against the real `provision.js` export. This used to be concatenated
#: onto app.js's source, because a file evaluated as one function body keeps
#: its declarations to itself; the module exports them by name instead.
PROVISION_ASSERTIONS = """
const cases = [
  ['http, chrome-with-bluetooth-hidden', false, false],
  ['http, browser really has none',      false, true ],
];
for (const [label, hasBt, secure] of cases) {
  const {card, tooltip} = provisionWarning(hasBt, secure);
  if (secure === false && !/secure page/.test(card))
    throw new Error(label + ': insecure page did not produce the HTTPS warning: ' + card);
}
const chromeOnHttps = provisionWarning(false, true);
if (!/Chrome\\/Edge/.test(chromeOnHttps.card))
  throw new Error('a secure page with no Web Bluetooth must name the browser');
const ok = provisionWarning(true, true);
if (ok.card !== '' || ok.tooltip !== '')
  throw new Error('a working setup must warn about nothing: ' + JSON.stringify(ok));
console.log('PROVISION_OK');
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_a_plain_http_page_is_told_it_needs_https_not_a_different_browser(tmp_path):
    """Two users on Chrome over HTTP were told their browser was unsupported.

    Web Bluetooth is secure-context-only, so `navigator.bluetooth` is undefined
    on plain HTTP no matter which browser is running. The old code tested for it
    before testing the context, so the one case that is both the most common and
    the most fixable — HA served over HTTP — reported the one thing the user
    could not act on.
    """
    harness = tmp_path / "provision.mjs"
    harness.write_text(
        DOM_STUB
        + f"const {{provisionWarning}} = await import({PROVISION_JS.as_uri()!r});\n"
        + PROVISION_ASSERTIONS
    )
    r = subprocess.run(["node", str(harness)], capture_output=True, text=True, timeout=60)
    assert "PROVISION_OK" in r.stdout, r.stderr.strip()[:2000]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_device_detail_bookmarks_distinguish_devices_and_accessories(tmp_path):
    """A BLE accessory may share a numeric id with its WiFi relay."""
    nav_js = JS_DIR / "nav.js"
    harness = tmp_path / "device_routes.mjs"
    harness.write_text(
        DOM_STUB
        + f"const {{parseDeviceRoute}} = await import({nav_js.as_uri()!r});\n"
        + """
const assert = (await import('node:assert/strict')).default;
assert.deepEqual(parseDeviceRoute('device/42'), {key: 'd42', hash: 'device/42'});
assert.deepEqual(parseDeviceRoute('accessory/42'), {key: 'a42', hash: 'accessory/42'});
for (const hash of ['device', 'device/', 'device/-1', 'device/0',
                    'device/42/extra', 'accessory/<script>', 'device/42?x=y']) {
  assert.equal(parseDeviceRoute(hash), null, hash);
}
console.log('ROUTES_OK');
"""
    )
    r = subprocess.run(["node", str(harness)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and "ROUTES_OK" in r.stdout, r.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_owner_activity_uses_recorded_sessions_and_keeps_missing_data_unknown(tmp_path):
    owner_js = JS_DIR / "owner-device.js"
    harness = tmp_path / "owner_activity.mjs"
    harness.write_text(
        DOM_STUB
        + f"const {{activityHtml}} = await import({owner_js.as_uri()!r});\n"
        + """
const assert = (await import('node:assert/strict')).default;
const html = activityHtml({sessions: [
  {kind: 'visit', duration_sec: 60, ts: 100, pet_name: '<img src=x>'},
  {kind: 'visit', duration_sec: 90, ts: 200, pet_name: '<img src=x>'},
  {kind: 'event', event_kind: 'cleaning', duration_sec: 300, ts: 300},
]}, 'litter');
assert.ok(html.includes('2<small>'));
assert.ok(html.includes('1:15'), 'a 75 s average reads as minutes and seconds');
assert.ok(!html.includes('<img src=x>'), 'pet names are escaped');
assert.ok(html.includes('&lt;img src=x&gt;'));
assert.ok(!activityHtml({error: 'offline'}, 'litter').includes('daily-stats'));
assert.ok(!activityHtml(null, 'litter').includes('daily-stats'));
const empty = activityHtml({sessions: []}, 'litter');
assert.ok(empty.includes('0<small>'));
assert.ok(empty.includes('—'), 'no average is invented before any visits');
console.log('ACTIVITY_OK');
"""
    )
    r = subprocess.run(["node", str(harness)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and "ACTIVITY_OK" in r.stdout, r.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_app_pages_show_retryable_errors_instead_of_fake_empty_states(tmp_path):
    harness = tmp_path / "app_errors.mjs"
    imports = "\n".join(
        f"const {name} = await import({(JS_DIR / (name + '.js')).as_uri()!r});"
        for name in ("pets", "setup", "capture", "patchers", "timeline")
    )
    harness.write_text(
        DOM_STUB
        + """
const boxes = new Map();
document.getElementById = id => {
  if (!boxes.has(id)) boxes.set(id, {innerHTML: '', addEventListener: noop,
    querySelector: () => null, prepend: child => {boxes.get(id).innerHTML = child.innerHTML;}});
  return boxes.get(id);
};
document.createElement = () => ({innerHTML: '', className: ''});
fetch = async () => ({ok: false, json: async () => ({error: '<img src=x> offline'})});
const assert = (await import('node:assert/strict')).default;
"""
        + imports
        + """
for (const [load, id, tab] of [
  [pets.loadPets, 'petsView', 'pets'],
  [setup.loadSetup, 'setupView', 'setup'],
  [capture.loadCapture, 'capView', 'capture'],
  [patchers.loadPatchers, 'patchView', 'patchers'],
  [timeline.loadTimeline, 'timelineView', 'timeline'],
]) {
  await load();
  const html = boxes.get(id).innerHTML;
  assert.ok(html.includes('role="status"'), tab);
  assert.ok(html.includes('data-tab="' + tab + '"'), 'retry returns to the failed page');
  assert.ok(html.includes('&lt;img src=x&gt; offline'), 'errors are escaped');
  assert.ok(!html.includes('<img src=x>'));
}
console.log('APP_ERRORS_OK');
"""
    )
    r = subprocess.run(["node", str(harness)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and "APP_ERRORS_OK" in r.stdout, r.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_cat_stats_escape_names_and_word_health_signs(tmp_path):
    js = JS_DIR / "cat-stats.js"
    harness = tmp_path / "cat_stats.mjs"
    harness.write_text(
        DOM_STUB
        + f"const {{litterStatsHtml, petStripHtml, healthNotes, duration}} = await import({js.as_uri()!r});\n"
        + """
const assert = (await import('node:assert/strict')).default;
const day = (date, visits, weight) => ({date, visits, weight});
const a = {pet_id: 1, pet_name: '<b>x</b>', visits: 3, visits_today: 1, avg_per_day: 1.5,
  avg_duration_sec: 60, latest_weight: 4200, avg_weight: 4150, weight_change: 100,
  last_visit: 100, days: [day('2026-12-02', 2, 4100), day('2026-12-03', 1, 4200)]};
const html = litterStatsHtml({pets: [a, {...a, pet_id: null}]}, 7);
assert.ok(!html.includes('<b>x</b>') && html.includes('&lt;b&gt;x'), 'names are escaped');
assert.equal((html.match(/cat-card/g) || []).length, 2);
const calm = {id: 1, latest_weight: 4000, feeder_ids: [],
  today: {visits: 2, meals: 0, grams: 0},
  health: {weight_change_pct: null, alerts: {weight_loss: false, no_visit: false, frequent_visits: false}}};
assert.deepEqual(healthNotes(calm), []);
assert.ok(!petStripHtml(calm).includes('cat-health'));
const sick = {...calm, health: {weight_change_pct: -6.2, visits_24h: 9, visits_per_day: 2.5,
  alerts: {weight_loss: true, no_visit: false, frequent_visits: true}}};
assert.deepEqual(healthNotes(sick).map(n => n.key), ['weight_loss', 'frequent_visits']);
assert.ok(healthNotes(sick)[0].text.includes('6.2') || healthNotes(sick)[0].text.includes('6,2'));
assert.equal((petStripHtml(sick).match(/cat-health/g) || []).length, 2);
assert.equal(duration(45), '45 sec');
assert.equal(duration(null), '—');
console.log('CATS_OK');
"""
    )
    r = subprocess.run(["node", str(harness)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and "CATS_OK" in r.stdout, r.stderr
