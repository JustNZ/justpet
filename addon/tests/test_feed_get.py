"""dev_feed_get must match the real cloud's responses — 21 of them were
captured through proxy mode from a D4SH on 2026-08-12, and the replay test
below reproduces one to the second."""
import json
import os
import time

import pytest
from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices.registry import DeviceRegistry
from petkit_local.http.handlers.feed import (
    _build_latest,
    _compute_next_tick,
    build_feed_payload,
    migrate_minute_schedule,
)
from petkit_local.http.server import create_app


def _set_tz(name):
    old = os.environ.get("TZ")
    os.environ["TZ"] = name
    time.tzset()
    return old


def _restore_tz(old):
    if old is None:
        os.environ.pop("TZ", None)
    else:
        os.environ["TZ"] = old
    time.tzset()


@pytest.fixture
def utc_tz():
    old = _set_tz("UTC")
    yield
    _restore_tz(old)


@pytest.fixture
def berlin_tz():
    old = _set_tz("Europe/Berlin")
    yield
    _restore_tz(old)


@pytest.fixture
def warsaw_tz():
    """The capture came from a device in Europe/Warsaw; countdown values
    depend on where local midnight is."""
    old = os.environ.get("TZ")
    os.environ["TZ"] = "Europe/Warsaw"
    time.tzset()
    yield
    if old is None:
        os.environ.pop("TZ", None)
    else:
        os.environ["TZ"] = old
    time.tzset()


def _app(device_type="d4sh"):
    reg = DeviceRegistry()
    reg.get_or_create(petkit_id=1, device_type=device_type, serial_number="SN1")
    config = {"api_url": "http://localhost:8080", "bucket_endpoint": "https://localhost:9000"}
    app = create_app(reg, config)
    return app, reg


async def _get_feed(client):
    r = await client.get("/6/d4sh/dev_feed_get",
                         headers={"X-Device": "id=1&nonce=x&timestamp=1&type=d4sh&sign=x"})
    return (await r.json())["result"]


# --- replay of a real cloud response ----------------------------------------
# proxy_http.jsonl, the longest dev_feed_get line: Wed 2026-08-12 18:01:38
# local. Four groups — Thursday's n_46560, Sunday's n_50100/n_71700,
# Wednesday's n_60540 (16:49, already past at capture time) — plus a deferred
# feed for Thursday 17:05. The cloud answered with exactly two latest entries:
# only tomorrow's feeds, Sunday's and next Wednesday's excluded.
CAPTURE_TS = 1786550498.7870133
CAPTURE_SCHEDULE = [
    {"re": "2,3,6,7", "it": []},
    {"re": "5", "it": [{"id": "n_46560", "t": 46560, "a1": 1, "a2": 0}]},
    {"re": "1", "it": [{"id": "n_50100", "t": 50100, "a1": 1, "a2": 0},
                       {"id": "n_71700", "t": 71700, "a1": 1, "a2": 6}]},
    {"re": "4", "it": [{"id": "n_60540", "t": 60540, "a1": 1, "a2": 0}]},
]
CLOUD_LATEST = [
    {"id": "s_20260813_46560", "t": 68061, "a1": 1, "a2": 0},
    {"id": "d_20260813_61500", "t": 83001, "a1": 0, "a2": 1},
]
CLOUD_NEXT_TICK = 83001


@pytest.mark.parametrize("device_type,scale", [("d3", 1), ("d4", 10), ("d4h", 10)])
async def test_single_hopper_poll_encodes_amount_without_changing_saved_portions(
        device_type, scale, warsaw_tz, monkeypatch):
    """D4H issue #36 wire regression; D3/D4 exercise the experimental mapping.

    Covers the schedule, its JSON copy, recurring countdowns and a deferred
    meal. Polling twice must not scale the persisted values a second time.
    """
    app, reg = _app(device_type)
    feed = {"schedule": [{"re": "1,2,3,4,5,6,7", "it": [
        {"id": "n_65000", "t": 65000, "a1": 2, "a2": 0}]}],
        "deferred": [{"id": "d_test", "a1": 3, "a2": 0,
                      "fire_at": CAPTURE_TS + 600}], "v": 2}
    reg.get(1).config["feed_schedule"] = feed
    original = json.loads(json.dumps(feed))
    monkeypatch.setattr("petkit_local.http.handlers.feed.time.time", lambda: CAPTURE_TS)
    async with TestClient(TestServer(app)) as client:
        results = []
        for _ in range(2):
            response = await client.get(f"/6/{device_type}/dev_feed_get",
                                        headers={"X-Device": f"id=1&type={device_type}"})
            results.append((await response.json())["result"])
    assert results[0] == results[1]
    group = results[0]["schedule"][0]
    # D3/D4 count on a UTC clock: 18:03:20 CEST is served as 16:03:20.
    t = 65000 - 7200 if device_type in ("d3", "d4") else 65000
    assert group["it"] == [{"id": f"n_{t}", "t": t, "a": 2 * scale}]
    assert json.loads(group["itemJsonString"]) == group["it"]
    assert {entry["a"] for entry in results[0]["latest"]} == {2 * scale, 3 * scale}
    assert all("a1" not in entry and "a2" not in entry
               for entry in results[0]["latest"])
    assert feed == original


def test_dual_hopper_amounts_stay_independent_in_live_payload(warsaw_tz):
    feed = {"schedule": [{"re": "1,2,3,4,5,6,7", "it": [
        {"id": "n_65000", "t": 65000, "a1": 2, "a2": 3}]}]}
    wire = build_feed_payload(feed, CAPTURE_TS, "d4sh", include_item_json=False)
    assert wire["schedule"][0]["it"][0] == feed["schedule"][0]["it"][0]
    assert "itemJsonString" not in wire["schedule"][0]
    assert all(entry["a1"] == 2 and entry["a2"] == 3 for entry in wire["latest"])


def test_replay_matches_cloud_exactly(warsaw_tz):
    deferred_fire = time.mktime((2026, 8, 13, 17, 5, 0, 0, 0, -1))
    feed = {
        "schedule": [dict(g, it=[dict(i) for i in g["it"]])
                     for g in CAPTURE_SCHEDULE],
        "deferred": [{"id": "d_20260813_61500", "a1": 0, "a2": 1,
                      "fire_at": deferred_fire}],
        "v": 2,
    }
    latest = _build_latest(feed, CAPTURE_TS)
    assert latest == CLOUD_LATEST
    assert _compute_next_tick(latest) == CLOUD_NEXT_TICK


def test_far_future_meals_stay_out_of_latest(warsaw_tz):
    """Sunday's meals, four days from the capture moment, are in `schedule`
    but the cloud never put them in `latest` — the window is today+tomorrow."""
    feed = {"schedule": [
        {"re": "1", "it": [{"id": "n_50100", "t": 50100, "a1": 1, "a2": 0}]},
    ], "v": 2}
    assert _build_latest(feed, CAPTURE_TS) == []
    assert _compute_next_tick([]) == 86340


def test_todays_own_passed_meal_is_excluded(warsaw_tz):
    """n_60540 is 16:49 on a Wednesday; at 18:01 the same Wednesday it is
    past, and the cloud did not list next week's instance either."""
    feed = {"schedule": [
        {"re": "4", "it": [{"id": "n_60540", "t": 60540, "a1": 1, "a2": 0}]},
    ], "v": 2}
    assert _build_latest(feed, CAPTURE_TS) == []


# --- serve-time behaviour ----------------------------------------------------

async def test_empty_schedule_matches_cloud():
    """No schedule: one all-week empty group, latest [], and the cloud's
    86340 constant — never a computed tick."""
    app, reg = _app()
    async with TestClient(TestServer(app)) as c:
        result = await _get_feed(c)
        assert set(result.keys()) == {"schedule", "nextTick", "latest"}
        assert result["schedule"] == [
            {"re": "1,2,3,4,5,6,7", "it": [], "itemJsonString": "[]"}]
        assert result["nextTick"] == 86340
        assert result["latest"] == []


async def test_recurring_meal_appears_with_live_countdown():
    """An all-week meal 2h from now must produce an s_ entry whose t is the
    seconds until it fires, and nextTick must be the last entry's t."""
    app, reg = _app()
    d = reg.get(1)
    now = time.time()
    lt = time.localtime(now)
    secs_since_midnight = lt.tm_hour * 3600 + lt.tm_min * 60 + lt.tm_sec
    future_t = (secs_since_midnight + 7200) % 86400
    d.config["feed_schedule"] = {
        "schedule": [{"re": "1,2,3,4,5,6,7", "it": [
            {"id": f"n_{future_t}", "t": future_t, "a1": 1, "a2": 0},
        ]}],
        "v": 2,
    }
    async with TestClient(TestServer(app)) as c:
        result = await _get_feed(c)
        entry = result["latest"][0]
        assert entry["id"].startswith("s_")
        assert entry["a1"] == 1 and entry["a2"] == 0
        assert 7100 < entry["t"] < 7300
        assert result["nextTick"] == max(e["t"] for e in result["latest"])


async def test_itemJsonString_matches_cloud_byte_for_byte():
    """The cloud serializes it[] with keys in alphabetical order and no
    whitespace."""
    app, reg = _app()
    d = reg.get(1)
    d.config["feed_schedule"] = {
        "schedule": [{"re": "5", "it": [
            {"id": "n_46560", "t": 46560, "a1": 1, "a2": 0},
        ]}],
        "v": 2,
    }
    async with TestClient(TestServer(app)) as c:
        result = await _get_feed(c)
        assert result["schedule"][0]["itemJsonString"] == \
            '[{"a1":1,"a2":0,"id":"n_46560","t":46560}]'
        assert json.loads(result["schedule"][0]["itemJsonString"]) == \
            result["schedule"][0]["it"]


async def test_deferred_feed_appears_in_latest():
    app, reg = _app()
    d = reg.get(1)
    future = time.time() + 3600
    d.config["feed_schedule"] = {
        "schedule": [{"re": "1,2,3,4,5,6,7", "it": []}],
        "deferred": [{"id": "d_20260813_61500", "a1": 0, "a2": 1, "fire_at": future}],
        "v": 2,
    }
    async with TestClient(TestServer(app)) as c:
        result = await _get_feed(c)
        d_entries = [e for e in result["latest"] if e["id"].startswith("d_")]
        assert len(d_entries) == 1
        assert 3550 < d_entries[0]["t"] < 3650
        assert result["nextTick"] == d_entries[0]["t"]


async def test_expired_deferred_is_pruned():
    app, reg = _app()
    d = reg.get(1)
    d.config["feed_schedule"] = {
        "schedule": [{"re": "1,2,3,4,5,6,7", "it": []}],
        "deferred": [{"id": "d_20260812_10000", "a1": 1, "a2": 0, "fire_at": time.time() - 60}],
        "v": 2,
    }
    async with TestClient(TestServer(app)) as c:
        result = await _get_feed(c)
        assert result["latest"] == []
        assert d.config["feed_schedule"]["deferred"] == []


async def test_far_future_deferred_is_kept_but_not_listed():
    """A deferred feed past tomorrow stays stored — it must not be pruned —
    but does not enter latest until its day comes into the window."""
    app, reg = _app()
    d = reg.get(1)
    far = time.time() + 5 * 86400
    d.config["feed_schedule"] = {
        "schedule": [{"re": "1,2,3,4,5,6,7", "it": []}],
        "deferred": [{"id": "d_20260817_50000", "a1": 1, "a2": 0, "fire_at": far}],
        "v": 2,
    }
    async with TestClient(TestServer(app)) as c:
        result = await _get_feed(c)
        assert result["latest"] == []
        assert len(d.config["feed_schedule"]["deferred"]) == 1


# --- minute-schedule migration ----------------------------------------------

def test_minute_schedule_is_migrated():
    """A 2.0.0/2.0.1 panel save stored t in minutes; it must come back as
    seconds with cloud-scheme ids, exactly once."""
    feed = {"schedule": [{"re": "1,2,3,4,5,6,7", "it": [
        {"id": "n_1082", "t": 1082, "a1": 1, "a2": 0},
        {"id": 2, "t": 963, "a1": 1, "a2": 0},
    ]}]}
    assert migrate_minute_schedule(feed) is True
    assert feed["schedule"][0]["it"] == [
        {"id": "n_64920", "t": 64920, "a1": 1, "a2": 0},
        {"id": "n_57780", "t": 57780, "a1": 1, "a2": 0},
    ]
    assert feed["v"] == 2
    assert migrate_minute_schedule(feed) is False


def test_stamped_early_morning_schedule_is_not_migrated():
    """Post-fix, a meal before 00:24 has t < 1440 legitimately; the v stamp
    is what keeps the migration off it."""
    feed = {"schedule": [{"re": "1", "it": [
        {"id": "n_1200", "t": 1200, "a1": 1, "a2": 0},
    ]}], "v": 2}
    assert migrate_minute_schedule(feed) is False
    assert feed["schedule"][0]["it"][0]["t"] == 1200


def test_seconds_schedule_without_stamp_is_left_alone():
    """Any meal at or past 00:24 proves the schedule is seconds-based; only
    the stamp is added."""
    feed = {"schedule": [{"re": "1", "it": [
        {"id": "n_46560", "t": 46560, "a1": 1, "a2": 0},
    ]}]}
    assert migrate_minute_schedule(feed) is False
    assert feed["schedule"][0]["it"][0]["t"] == 46560
    assert feed["v"] == 2


def test_mqtt_dev_feed_get_serves_the_same_wire_encoding_as_http():
    """A single-hopper model reads `a`, never the stored `a1`, whichever
    transport it asks over — the MQTT branch once returned the stored dict."""
    from petkit_local.devices.ble import BLERegistry
    from petkit_local.mqtt.bridge import MQTTBridge

    reg = DeviceRegistry()
    d = reg.get_or_create(petkit_id=1, device_type="d4", serial_number="SN")
    d.config["feed_schedule"] = {"v": 2, "gramsPerPortion": 10, "schedule": [
        {"re": "1,2,3,4,5,6,7", "it": [{"id": "n_60", "t": 60, "a1": 0.2, "a2": 0}]}]}
    body = MQTTBridge(reg, None, BLERegistry())._user_get_payload(d, "dev_feed_get")
    assert body["result"]["schedule"][0]["it"] == [{"id": "n_60", "t": 60, "a": 2}]
    assert "gramsPerPortion" not in body["result"]


@pytest.mark.parametrize("device_type,esp32", [("d3", True), ("d4", True),
                                               ("d4h", False), ("d4sh", False)])
def test_esp32_feeders_get_meals_descending_and_every_day_covered(device_type, esp32, utc_tz):
    """localkit's live-tested D3/D4 shape: items newest-first and an empty group
    for the weekdays without meals. The Linux feeders keep what works."""
    from petkit_local.http.handlers.feed import build_feed_payload

    feed = {"schedule": [{"re": "2,3", "it": [
        {"id": "n_25200", "t": 25200, "a1": 1, "a2": 0},
        {"id": "n_58500", "t": 58500, "a1": 2, "a2": 0}]}]}
    out = build_feed_payload(feed, CAPTURE_TS, device_type)
    times = [m["t"] for m in out["schedule"][0]["it"]]
    if esp32:
        assert times == [58500, 25200]
        assert out["schedule"][1] == {"re": "1,4,5,6,7", "it": [], "itemJsonString": "[]"}
        assert json.loads(out["schedule"][0]["itemJsonString"]) == out["schedule"][0]["it"]
    else:
        assert times == [25200, 58500]
        assert len(out["schedule"]) == 1
    assert feed["schedule"][0]["it"][0]["t"] == 25200  # stored order untouched


# --- ESP32 feeders count meals on a UTC clock --------------------------------
# 2026-12-01, Europe/Berlin: a D3 and two D4s stamped a 06:31 manual feed with
# `"time": 19885` (05:31 UTC), and a served 06:30 meal had the D4s counting
# down to 07:30. Monday 2026-11-30 12:00 CET is used as "now".
BERLIN_WINTER_NOW = 1796036400.0  # 2026-11-30 12:00 CET
BERLIN_SUMMER_NOW = 1785492000.0  # 2026-07-31 12:00 CEST


@pytest.mark.parametrize("device_type", ["d3", "d4"])
def test_esp32_meal_times_are_served_in_utc(device_type, berlin_tz):
    feed = {"schedule": [{"re": "1,2,3,4,5,6,7", "it": [
        {"id": "n_23400", "t": 23400, "a1": 3, "a2": 0},
        {"id": "n_43200", "t": 43200, "a1": 1, "a2": 0}]}]}
    out = build_feed_payload(feed, BERLIN_WINTER_NOW, device_type)
    assert len(out["schedule"]) == 1
    group = out["schedule"][0]
    assert group["re"] == "1,2,3,4,5,6,7"
    assert [(m["id"], m["t"]) for m in group["it"]] == [("n_39600", 39600),
                                                        ("n_19800", 19800)]
    assert json.loads(group["itemJsonString"]) == group["it"]
    assert feed["schedule"][0]["it"][0]["t"] == 23400  # stored plan untouched
    # The countdowns stay absolute: still 06:30 local tomorrow.
    assert out["latest"][0]["t"] == 23400 + 12 * 3600


def test_esp32_summer_offset_is_two_hours(berlin_tz):
    feed = {"schedule": [{"re": "1,2,3,4,5,6,7", "it": [
        {"id": "n_23400", "t": 23400, "a1": 3, "a2": 0}]}]}
    out = build_feed_payload(feed, BERLIN_SUMMER_NOW, "d4")
    assert out["schedule"][0]["it"][0]["t"] == 23400 - 7200


def test_esp32_meal_before_utc_midnight_moves_to_the_previous_weekday(berlin_tz):
    """00:30 Monday in Berlin is 23:30 UTC on Sunday."""
    feed = {"schedule": [{"re": "2", "it": [
        {"id": "n_1800", "t": 1800, "a1": 1, "a2": 0},
        {"id": "n_28800", "t": 28800, "a1": 2, "a2": 0}]}]}
    out = build_feed_payload(feed, BERLIN_WINTER_NOW, "d4")
    groups = {g["re"]: [m["t"] for m in g["it"]] for g in out["schedule"]}
    assert groups == {"1": [84600], "2": [25200], "3,4,5,6,7": []}
    covered = sorted(int(d) for g in out["schedule"] for d in g["re"].split(","))
    assert covered == [1, 2, 3, 4, 5, 6, 7]


def test_linux_feeders_keep_local_meal_times(berlin_tz):
    feed = {"schedule": [{"re": "1,2,3,4,5,6,7", "it": [
        {"id": "n_23400", "t": 23400, "a1": 3, "a2": 0}]}]}
    out = build_feed_payload(feed, BERLIN_WINTER_NOW, "d4h")
    assert out["schedule"][0]["it"][0]["t"] == 23400


async def test_esp32_feeder_refetches_when_the_utc_offset_changes(berlin_tz):
    from petkit_local.devices import feed_plan

    reg = DeviceRegistry()
    d = reg.get_or_create(petkit_id=7, device_type="d4", serial_number="SN7")
    d.config["feed_schedule"] = {"v": 2, "schedule": [{"re": "1", "it": []}]}
    last: dict = {}
    dst_start = 1774746000.0  # 2026-03-29 01:00 UTC, CET -> CEST
    await feed_plan.watch_once(reg, None, None, last, now=dst_start - 60)
    assert not d.command_queue
    await feed_plan.watch_once(reg, None, None, last, now=dst_start - 1)
    assert not d.command_queue
    await feed_plan.watch_once(reg, None, None, last, now=dst_start + 60)
    assert [c["payload"] for c in d.command_queue] == [{"feed_get": "1"}]
