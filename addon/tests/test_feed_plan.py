"""The feeding plan: next meal, pause, switched-off meals, missed-meal watch,
one-off feeds, copying a schedule, and backup/restore."""
from __future__ import annotations

import json
import time

import pytest
from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices import feed_plan
from petkit_local.devices.base import Device, Refused
from petkit_local.devices.ble import BLERegistry
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.events import codes
from petkit_local.events.normalize import apply_derived_state
from petkit_local.ha.categories import get_entities_for_device
from petkit_local.ha.commands import handle_ha_command
from petkit_local.http.handlers.feed import build_feed_payload
from petkit_local.web.hub import EventHub
from petkit_local.web.panel import create_panel_app

DAILY = "1,2,3,4,5,6,7"


def _at(hour, minute=0, day_offset=0, now=None):
    now = time.time() if now is None else now
    return feed_plan.local_midnight(now, day_offset) + hour * 3600 + minute * 60


def _feed(*meals, **extra):
    return {"schedule": [{"re": DAILY, "it": [
        {"id": f"n_{t}", "t": t, "a1": a, "a2": 0, **({"off": 1} if off else {})}
        for t, a, off in meals]}], "v": 2, **extra}


def _feeder(device_type="d4", feed=None):
    d = Device(device_type=device_type, petkit_id=1, serial_number="SN")
    if feed is not None:
        d.config["feed_schedule"] = feed
    return d


# --- what is served ---------------------------------------------------------

def test_a_switched_off_meal_is_kept_but_never_served():
    feed = _feed((25200, 3, False), (43200, 1, True))
    payload = build_feed_payload(feed, _at(1), "d4")
    served = [i["t"] for g in payload["schedule"] for i in g["it"]]
    assert served == [25200]
    assert all("off" not in i for g in payload["schedule"] for i in g["it"])
    assert {e["id"].rsplit("_", 1)[1] for e in payload["latest"]} == {"25200"}
    assert len(feed["schedule"][0]["it"]) == 2  # stored untouched


def test_a_paused_plan_serves_no_meals_but_one_off_feeds_still_fire():
    now = _at(1)
    feed = _feed((25200, 3, False), paused=True,
                 deferred=[{"id": "d_x", "a1": 2, "a2": 0, "fire_at": now + 3600}])
    payload = build_feed_payload(feed, now, "d4")
    assert all(not g["it"] for g in payload["schedule"])
    assert [e["id"] for e in payload["latest"]] == ["d_x"]
    assert payload["latest"][0]["a"] == 20
    assert "paused" not in json.dumps(payload)


def test_expired_one_off_feeds_are_still_pruned_from_the_stored_plan():
    now = _at(12)
    feed = _feed(deferred=[{"id": "d_old", "a1": 1, "a2": 0, "fire_at": now - 10}])
    build_feed_payload(feed, now, "d4")
    assert feed["deferred"] == []


# --- next meal ----------------------------------------------------------------

def test_next_meal_skips_switched_off_meals_and_rolls_to_tomorrow():
    now = _at(13)
    feed = _feed((25200, 3, False), (50400, 1, True))  # 07:00 on, 14:00 off
    nxt = feed_plan.next_meal(feed, now)
    assert nxt["fire"] == _at(7, day_offset=1, now=now)
    d = _feeder("d4", feed)
    plan = feed_plan.plan_state(d, now)
    assert plan["nextMealText"].startswith("07:00 · 3 portions")
    assert plan["nextMealGrams"] == 30.0
    assert plan["enabled"] is True


def test_a_d3_meal_is_described_in_grams():
    d = _feeder("d3", _feed((25200, 25, False)))
    plan = feed_plan.plan_state(d, _at(1))
    assert plan["nextMealText"] == "07:00 · 25 g"
    assert plan["nextMealGrams"] == 25


def test_a_paused_plan_has_no_next_meal():
    d = _feeder("d4", _feed((25200, 3, False), paused=True))
    plan = feed_plan.plan_state(d, _at(1))
    assert plan["enabled"] is False and plan["nextMeal"] is None


# --- the missed-meal watch ----------------------------------------------------

def test_the_first_check_only_sets_the_cursor():
    d = _feeder("d4", _feed((25200, 3, False)))
    assert feed_plan.check_missed(d, _at(12)) == []
    assert not d.state.get("mealMissed")


def test_a_meal_with_no_dispense_report_is_missed_and_a_hand_feed_clears_it():
    d = _feeder("d4", _feed((25200, 3, False)))
    feed_plan.check_missed(d, _at(6))
    missed = feed_plan.check_missed(d, _at(7, 11))
    assert [m["t"] for m in missed] == [25200]
    assert d.state["mealMissed"] is True
    assert d.state["lastMissedMealText"].startswith("07:00")
    # Judged once, not again on the next tick.
    assert feed_plan.check_missed(d, _at(7, 12)) == []
    feed_plan.note_dispense(d, _at(7, 13))
    assert d.state["mealMissed"] is False


def test_a_meal_that_ran_is_not_missed_even_a_little_early():
    d = _feeder("d4", _feed((25200, 3, False)))
    feed_plan.check_missed(d, _at(6))
    feed_plan.note_dispense(d, _at(6, 59) + 54)  # 6 s early, like localkit saw
    assert feed_plan.check_missed(d, _at(7, 11)) == []
    assert d.state.get("lastMealOk")


def test_a_switched_off_or_paused_meal_is_never_missed():
    d = _feeder("d4", _feed((25200, 3, True)))
    feed_plan.check_missed(d, _at(6))
    assert feed_plan.check_missed(d, _at(8)) == []
    d.config["feed_schedule"] = _feed((25200, 3, False), paused=True)
    d.state.pop("feedWatchCursor")
    feed_plan.check_missed(d, _at(6))
    assert feed_plan.check_missed(d, _at(8)) == []


def test_a_feed_event_counts_as_a_dispense_and_eating_does_not():
    d = _feeder("d4")
    apply_derived_state(d, "feed_over", {})
    assert len(d.state["recentFeeds"]) == 1
    cam = _feeder("d4h")
    apply_derived_state(cam, "eat_start", {})
    assert not cam.state.get("recentFeeds")
    assert not feed_plan.is_dispense(codes.lookup("feed_stop", "d4"))


async def test_the_watcher_publishes_a_plan_that_moved():
    class Pub:
        def __init__(self):
            self.states = []

        async def publish_state(self, device):
            self.states.append(device.petkit_id)

    class Hub:
        def __init__(self):
            self.events = []

        def publish(self, kind, device_id, summary):
            self.events.append((kind, summary))

    reg = DeviceRegistry()
    d = reg.get_or_create(petkit_id=1, device_type="d4", serial_number="SN")
    d.config["feed_schedule"] = _feed((25200, 3, False))
    pub, hub, last = Pub(), Hub(), {}
    await feed_plan.watch_once(reg, pub, hub, last, now=_at(6))
    assert pub.states == [1]
    await feed_plan.watch_once(reg, pub, hub, last, now=_at(6, 1))
    assert pub.states == [1]  # nothing moved
    await feed_plan.watch_once(reg, pub, hub, last, now=_at(7, 11))
    assert pub.states == [1, 1]
    assert hub.events and hub.events[0][0] == "feed"


# --- Home Assistant -----------------------------------------------------------

def test_every_feeder_gets_the_plan_entities():
    keys = {e.key for e in get_entities_for_device(_feeder("d3"))}
    assert {"next_meal", "next_meal_amount", "meal_missed", "last_missed_meal",
            "last_schedule_fetch", "feeding_schedule_active"} <= keys


def test_the_ha_switch_pauses_and_resumes_and_pushes_the_schedule():
    d = _feeder("d4", _feed((25200, 3, False)))
    switch = next(e for e in get_entities_for_device(d) if e.key == "feeding_schedule_active")
    suffix, env = handle_ha_command(d, switch, "OFF")
    assert d.config["feed_schedule"]["paused"] is True
    assert suffix == "property/set"
    wire = json.loads(env["params"]["feed"])
    assert all(not g["it"] for g in wire["schedule"])
    assert d.command_queue[-1]["payload"] == {"feed_get": "1"}
    handle_ha_command(d, switch, "ON")
    assert "paused" not in d.config["feed_schedule"]


# --- the panel ----------------------------------------------------------------

class FakeBridge:
    _client = None

    async def publish_to_device(self, device, suffix, payload):  # pragma: no cover
        raise AssertionError("not connected")


def _panel(*types):
    reg = DeviceRegistry()
    for i, t in enumerate(types, start=1):
        reg.get_or_create(petkit_id=i, device_type=t, serial_number=f"SN{i}")
    ble = BLERegistry()
    app = create_panel_app(reg, ble, EventHub(),
                           {"api_url": "http://x/6/", "capture": False,
                            "capture_dir": "/nope"}, FakeBridge())
    return app, reg, ble


async def _client(app):
    c = TestClient(TestServer(app))
    await c.start_server()
    return c


async def test_saving_keeps_switched_off_meals_and_existing_one_off_feeds():
    app, reg, _ = _panel("d4")
    reg.get(1).config["feed_schedule"] = _feed(
        deferred=[{"id": "d_1", "a1": 1, "a2": 0, "fire_at": time.time() + 9999}])
    c = await _client(app)
    try:
        value = {"schedule": [{"re": DAILY, "it": [
            {"t": 25200, "a1": 2, "a2": 0, "off": True}]}]}
        r = await c.post("/api/devices/1/schedule",
                         data=json.dumps({"target": "feed_schedule", "value": value}))
        assert r.status == 200
        stored = reg.get(1).config["feed_schedule"]
        assert stored["schedule"][0]["it"][0]["off"] == 1
        assert stored["deferred"][0]["id"] == "d_1"
    finally:
        await c.close()


async def test_pausing_from_the_panel_and_reading_the_plan():
    app, reg, _ = _panel("d4")
    reg.get(1).config["feed_schedule"] = _feed((25200, 3, False))
    c = await _client(app)
    try:
        r = await c.post("/api/devices/1/feed-plan", data=json.dumps({"paused": True}))
        body = await r.json()
        assert r.status == 200 and body["enabled"] is False
        assert reg.get(1).config["feed_schedule"]["paused"] is True
        r = await c.post("/api/devices/1/feed-plan", data=json.dumps({"paused": "no"}))
        assert r.status == 400
        detail = await (await c.get("/api/devices/1")).json()
        assert detail["plan"]["enabled"] is False
    finally:
        await c.close()


async def test_one_off_feeds_take_tenths_on_a_d4_and_grams_on_a_d3():
    app, reg, _ = _panel("d4", "d3")
    tomorrow = time.strftime("%Y-%m-%d", time.localtime(time.time() + 86400))
    c = await _client(app)
    try:
        r = await c.post("/api/devices/1/deferred-feed", data=json.dumps(
            {"date": tomorrow, "time": "08:00", "a1": 0.2}))
        assert (await r.json())["feed"]["a1"] == 0.2
        r = await c.post("/api/devices/2/deferred-feed", data=json.dumps(
            {"date": tomorrow, "time": "08:00", "a1": 15.5}))
        assert r.status == 400  # whole grams only
        r = await c.post("/api/devices/2/deferred-feed", data=json.dumps(
            {"date": tomorrow, "time": "08:00", "a1": 0}))
        assert r.status == 400
    finally:
        await c.close()


async def test_copying_a_schedule_between_alike_feeders_only():
    app, reg, _ = _panel("d4", "d4", "d3")
    reg.get(1).config["feed_schedule"] = _feed((25200, 1.5, False), gramsPerPortion=12)
    reg.get(2).config["feed_schedule"] = _feed(gramsPerPortion=8)
    c = await _client(app)
    try:
        detail = await (await c.get("/api/devices/1")).json()
        assert [t["id"] for t in detail["feedCopyTargets"]] == [2]
        r = await c.post("/api/devices/1/feed-schedule/copy", data=json.dumps({"to": 2}))
        assert r.status == 200
        copied = reg.get(2).config["feed_schedule"]
        assert copied["schedule"][0]["it"][0]["a1"] == 1.5
        assert copied["gramsPerPortion"] == 8  # the target's own estimate
        r = await c.post("/api/devices/1/feed-schedule/copy", data=json.dumps({"to": 3}))
        assert r.status == 400
    finally:
        await c.close()


async def test_a_backup_round_trips_and_restores_by_merging():
    app, reg, _ = _panel("d4")
    dev = reg.get(1)
    dev.set_label("Küche")
    dev.config["feed_schedule"] = _feed((25200, 2, False))
    c = await _client(app)
    try:
        r = await c.get("/api/backup")
        assert r.status == 200
        assert "attachment" in r.headers["Content-Disposition"]
        backup = await r.json()
        assert backup["format"] == "petkit-local-backup"
        secret = dev.mqtt_device_secret

        # Changes made after the backup are undone by restoring it...
        dev.set_label("Neu")
        dev.config["feed_schedule"] = _feed()
        # ...and a device missing here is recreated whole.
        extra = Device(device_type="d3", petkit_id=7, serial_number="SN7")
        backup["devices"]["7"] = extra.to_dict()
        backup["devices"]["1"]["mqtt_device_secret"] = "from-the-backup"

        r = await c.post("/api/backup", data=json.dumps(backup))
        body = await r.json()
        assert r.status == 200 and body["updated"] == [1] and body["added"] == [7]
        assert dev.label == "Küche"
        assert dev.config["feed_schedule"]["schedule"][0]["it"][0]["a1"] == 2
        assert dev.mqtt_device_secret == secret  # credentials of a known device kept
        assert reg.get(7).mqtt_device_secret == extra.mqtt_device_secret

        r = await c.post("/api/backup", data=json.dumps({"format": "other"}))
        assert r.status == 400
    finally:
        await c.close()


@pytest.mark.parametrize("dtype", ["d4", "d3"])
def test_the_panel_state_doc_carries_the_plan(dtype):
    from petkit_local.web.api.devices import _state_doc
    assert "plan" in _state_doc(_feeder(dtype, _feed((25200, 1, False))))
    assert "plan" not in _state_doc(Device(device_type="t5", petkit_id=2, serial_number="X"))


# --- 2.1.7: manual amount, hopper estimate, profiles, history, diagnostics ---

def _entity(device, key):
    return next(e for e in get_entities_for_device(device) if e.key == key)


@pytest.mark.parametrize("dtype,value,wire", [("d3", "15", 15), ("d4", "0.3", 3),
                                             ("d4h", "2", 20)])
def test_the_feed_button_dispenses_the_manual_amount(dtype, value, wire):
    d = _feeder(dtype)
    _, env = handle_ha_command(d, _entity(d, "feed"), "PRESS")
    assert env["params"]["amount"] == 10  # unchanged default: 10 g / 1 portion
    handle_ha_command(d, _entity(d, "manual_feed_amount"), value)
    _, env = handle_ha_command(d, _entity(d, "feed"), "PRESS")
    assert env["params"]["amount"] == wire


def test_a_dual_hopper_has_no_manual_amount_number():
    keys = {e.key for e in get_entities_for_device(_feeder("d4sh"))}
    assert "manual_feed_amount" not in keys


def test_the_hopper_estimate_counts_down_and_predicts_a_date():
    now = _at(6)
    d = _feeder("d3", _feed((25200, 20, False), (64800, 20, False)))  # 40 g/day
    handle_ha_command(d, _entity(d, "food_remaining"), "200")
    plan = feed_plan.plan_state(d, now)
    assert plan["foodLeft"] == 200 and plan["dailyGrams"] == 40
    assert plan["foodLastsUntil"] == feed_plan.iso(now + 5 * 86400)
    # A D3 report carries grams; a report without amount falls back to the meal.
    feed_plan.consume(d, {"real_amount": 18}, _at(7))
    assert feed_plan.food_left(d) == 182
    feed_plan.consume(d, {}, _at(18, 1))
    assert feed_plan.food_left(d) == 162


def test_a_d4_report_is_read_in_tenths_of_a_portion():
    d = _feeder("d4", _feed(gramsPerPortion=12))
    feed_plan.set_food_left(d, 100)
    feed_plan.consume(d, {"real_amount": 20}, _at(9))  # 2 portions
    assert feed_plan.food_left(d) == 76


def test_a_manual_feed_without_amount_uses_what_we_sent():
    d = _feeder("d4", _feed(gramsPerPortion=10))
    feed_plan.set_food_left(d, 100)
    handle_ha_command(d, _entity(d, "manual_feed_amount"), "0.5")
    handle_ha_command(d, _entity(d, "feed"), "PRESS")
    feed_plan.consume(d, {})
    assert feed_plan.food_left(d) == 95


def test_feed_done_events_consume_but_starts_do_not():
    d = _feeder("d3", _feed())
    feed_plan.set_food_left(d, 50)
    apply_derived_state(d, "feed_start", {"real_amount": 10})
    assert feed_plan.food_left(d) == 50
    apply_derived_state(d, "feed_over", {"real_amount": 10})
    assert feed_plan.food_left(d) == 40


async def test_profiles_save_apply_delete_and_become_an_ha_select():
    app, reg, _ = _panel("d4")
    d = reg.get(1)
    d.config["feed_schedule"] = _feed((25200, 2, False))
    c = await _client(app)
    try:
        assert "feeding_profile" not in {e.key for e in get_entities_for_device(d)}
        r = await c.post("/api/devices/1/feed-profiles",
                         data=json.dumps({"action": "save", "name": " Normal "}))
        assert (await r.json())["profiles"] == ["Normal"]
        d.config["feed_schedule"] = _feed((43200, 1, False))
        await c.post("/api/devices/1/feed-profiles",
                     data=json.dumps({"action": "save", "name": "Diät"}))
        select = _entity(d, "feeding_profile")
        assert select.options == ["Diät", "Normal"]
        assert feed_plan.plan_state(d)["profile"] == "Diät"

        r = await c.post("/api/devices/1/feed-profiles",
                         data=json.dumps({"action": "apply", "name": "Normal"}))
        assert r.status == 200
        assert d.config["feed_schedule"]["schedule"][0]["it"][0]["t"] == 25200
        assert feed_plan.active_profile(d) == "Normal"
        # Editing the meals afterwards makes it custom again.
        d.config["feed_schedule"]["schedule"][0]["it"][0]["a1"] = 5
        assert feed_plan.active_profile(d) == ""

        # HA's select applies the same way.
        handle_ha_command(d, select, "Diät")
        assert d.config["feed_schedule"]["schedule"][0]["it"][0]["t"] == 43200
        with pytest.raises(Refused):
            handle_ha_command(d, select, "Nope")

        r = await c.post("/api/devices/1/feed-profiles",
                         data=json.dumps({"action": "delete", "name": "Diät"}))
        assert (await r.json())["profiles"] == ["Normal"]
        r = await c.post("/api/devices/1/feed-profiles",
                         data=json.dumps({"action": "apply", "name": "Diät"}))
        assert r.status == 400
    finally:
        await c.close()


async def test_feeding_history_totals_and_csv():
    from petkit_local.events.store import EventStore

    app, reg, _ = _panel("d3")
    store = EventStore(":memory:")
    await store.connect()
    app["event_store"] = store
    now = time.time()
    for i, (ts, amount, manual) in enumerate([(now - 60, 20, 0), (now - 120, 15, 1),
                                               (now - 86400, 30, 0)]):
        await store.upsert_event({
            "event_uid": f"e{i}", "device_id": 1, "device_type": "d3",
            "event_type": "feed_over", "event_kind": "feeding", "ts": ts,
            "content_json": json.dumps({"real_amount": amount, "manual": manual}),
            "created_at": ts})
    await store.upsert_event({
        "event_uid": "s", "device_id": 1, "device_type": "d3", "event_type": "feed_start",
        "event_kind": "feeding", "ts": now - 59, "content_json": "{}", "created_at": now})
    c = await _client(app)
    try:
        body = await (await c.get("/api/devices/1/feed-stats?days=7")).json()
        assert len(body["days"]) == 7
        assert sum(x["feeds"] for x in body["days"]) == 3
        assert sum(x["grams"] for x in body["days"]) == 65
        assert body["estimated"] is False
        # Today's dispenses, as listed for laying against the plan: the same
        # count as today's bucket (robust to running just after midnight).
        assert len(body["today"]) == body["days"][-1]["feeds"]
        assert all({"ts", "manual", "grams"} <= set(f) for f in body["today"])
        r = await c.get("/api/devices/1/feed-history.csv?days=7")
        text = await r.text()
        assert r.headers["Content-Type"].startswith("text/csv")
        lines = text.strip().splitlines()
        assert lines[0].startswith("date,time,kind,grams")
        assert len(lines) == 4 and any(",manual,15" in line for line in lines)
    finally:
        await c.close()
        await store.close()


def test_every_wifi_device_reports_last_seen_and_firmware():
    from petkit_local.ha.publisher import HAPublisher

    for dtype in ("t5", "d4", "w7h"):
        d = Device(device_type=dtype, petkit_id=1, serial_number="SN", firmware="1.2.3")
        keys = {e.key for e in get_entities_for_device(d)}
        assert {"last_seen", "firmware"} <= keys
        doc = HAPublisher(DeviceRegistry(), {})._build_state(d)
        assert doc["device"] == {"lastSeen": None, "firmware": "1.2.3"}
        d.last_seen = 1_800_000_000
        assert HAPublisher(DeviceRegistry(), {})._build_state(d)["device"]["lastSeen"]


async def test_the_watcher_refreshes_last_seen_on_any_device():
    class Pub:
        def __init__(self):
            self.n = 0

        async def publish_state(self, device):
            self.n += 1

    reg = DeviceRegistry()
    d = reg.get_or_create(petkit_id=1, device_type="t5", serial_number="SN")
    pub, last = Pub(), {}
    await feed_plan.watch_once(reg, pub, None, last)
    await feed_plan.watch_once(reg, pub, None, last)
    assert pub.n == 1
    d.last_seen = time.time() + 600
    await feed_plan.watch_once(reg, pub, None, last)
    assert pub.n == 2
