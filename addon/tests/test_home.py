"""`/api/home`: the owner-facing cards are a selection of the resolved entities."""
from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices import defaults
from petkit_local.devices.ble import BLERegistry
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.web.api.home import accessory_card, device_card
from petkit_local.web.hub import EventHub
from petkit_local.web.panel import create_panel_app


def _t5(reg, **state):
    d = reg.get_or_create(petkit_id=11, device_type="t5", serial_number="SN5")
    d.config.setdefault("settings", defaults.default_settings(d))
    d.config.setdefault("local", {})["name"] = "Katzenklo"
    d.online = True
    d.state.update({"sandPercent": 85, "errorMsg": "", "boxFull": 0,
                    "workingState": -1, **state})
    return d


def test_a_litter_card_carries_name_model_tiles_and_daily_buttons():
    card = device_card(_t5(DeviceRegistry()))
    assert card["name"] == "Katzenklo" and card["named"] and card["kind"] == "litter"
    assert card["status"] == "ready"
    tiles = [t["key"] for t in card["tiles"]]
    assert tiles[0] == "litter_percent" and len(tiles) <= 3
    assert card["tiles"][0]["value"] == 85
    assert [a["key"] for a in card["actions"]] == ["cleaning_start", "deodorize", "light"]
    assert card["problems"] == []


def test_problems_are_a_fault_message_or_a_problem_sensor_that_is_on():
    card = device_card(_t5(DeviceRegistry(), errorMsg="scale, OLED", boxFull=1))
    keys = {p["key"]: p["value"] for p in card["problems"]}
    assert keys["error"] == "scale, OLED"
    assert "waste_bin" in keys


def test_status_follows_work_and_liveness():
    reg = DeviceRegistry()
    assert device_card(_t5(reg, workingState=0))["status"] == "working"
    d = _t5(reg)
    d.online = False
    assert device_card(d)["status"] == "offline"


def test_an_unnamed_device_is_called_by_its_model():
    reg = DeviceRegistry()
    d = reg.get_or_create(petkit_id=12, device_type="d4", serial_number="SN4")
    card = device_card(d)
    assert card["name"] == card["model"] and not card["named"]
    assert card["kind"] == "feeder"
    assert [a["key"] for a in card["actions"]] == ["feed"]


def test_an_accessory_card_reads_its_own_states_and_names_its_parent():
    reg = DeviceRegistry()
    parent = reg.get_or_create(petkit_id=13, device_type="d3", serial_number="SN3")
    parent.config.setdefault("local", {})["name"] = "Futter"
    parent.online = True
    ble = BLERegistry()
    acc = ble.register(petkit_id=400010731, ble_type="ctw3", mac="aa", link_with=13)
    acc.last_seen = 1.0
    acc.state = {"states": {"batteryPercent": 71, "lackWarning": 1}}
    card = accessory_card(acc, parent)
    assert card["ble"] and card["parent_name"] == "Futter" and card["online"]
    assert any(t["key"] == "ctw3_battery" and t["value"] == 71 for t in card["tiles"])
    assert any(p["key"] == "ctw3_water_lack" for p in card["problems"])


async def test_the_endpoint_lists_devices_then_accessories():
    reg = DeviceRegistry()
    _t5(reg)
    ble = BLERegistry()
    ble.register(petkit_id=400010731, ble_type="ctw3", mac="aa", link_with=11)
    app = create_panel_app(reg, ble, EventHub(),
                           {"api_url": "http://x/6/", "capture": False, "capture_dir": "/nope"},
                           None)
    c = TestClient(TestServer(app))
    await c.start_server()
    try:
        r = await c.get("/api/home")
        assert r.status == 200
        body = await r.json()
        assert [d["id"] for d in body["devices"]] == [11, 400010731]
        assert [d["ble"] for d in body["devices"]] == [False, True]
    finally:
        await c.close()
