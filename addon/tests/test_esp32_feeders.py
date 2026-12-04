"""The D3/D4 (ESP32 feeders) against what their own firmware sends and parses.

The two state reports are the owner's real ones (2026-12-04), verbatim. What
each field means is in `codes.ESP32_NO_NEXT_MEAL` and the tables after it.
"""
import json
from datetime import datetime

import pytest

from petkit_local.devices import defaults
from petkit_local.devices.base import Device
from petkit_local.devices.state_parsers import normalize_property_params, parse_state_report
from petkit_local.events import codes
from petkit_local.ha.categories import get_entities_for_device, get_excluded_entities
from petkit_local.ha.commands import ALL_ACTIONS, handle_ha_command
from petkit_local.http.handlers.heartbeat import _to_heartbeat_content

D4_REPORT = {
    "wifi": {"ssid": "x", "rsq": -68, "bssid": "dc15c8e528dd"}, "hardware": 1,
    "firmware": "1.302", "locale": "Europe/Berlin", "timezone": "1.0",
    "err": {"DC": 0, "sys": 0, "rtc_c": 0, "moto": 0, "grat": 0, "blk_f": 0,
            "blk_d": 0, "ir": 0},
    "ir": 0, "grat": 0, "batV": 444, "DCV": 4951, "runtime": 52, "ubat": 0,
    "door": 0, "ota": 0, "food": 1, "feeding": 0,
    "other": "heap:88048,res:1,rl=0,wlp=10,tswd=0_0,boffw=1,won=0,inff=0,"
             "wres=0,valid:1,snxt:0,cntd:108,rpts=2,fof=0,ct=0,onl=1",
}

D3_REPORT = {
    "err": {"DC": 0, "bat": 0, "mcu": 0, "moto": 0, "falldown": 0, "foodIR": 0,
            "hallP": 0, "scale": 0, "rtc_1": 0, "rtc_2": 0, "grat": 0, "proxL": 0,
            "proxR": 0, "powc": 0, "temp": 0, "scaleD": 0, "hallB": 0, "bowl": 0},
    "sensor": {"b_hall": 0, "p_hall": 0, "ir": 1, "prox_l_adc": 1544, "prox_r_adc": 251},
    "batV": 4246, "DCV": 6068, "runtime": 13573, "ubat": 0, "prox": 3,
    "feeding": 0, "weight": 10, "broadcast": {"start_time": 0, "duration": 0},
    "eating": 1, "ready": [1],
    "other": "heap:54484,res:4,zw:8765272,nw:8961845,sl:414,sd:53995_52697,bw:10,"
             "PX:81-84,PXS:2014-1176,t:283,wc:1,mc:114,rep=1,rl=3235,wpl=19,"
             "tswd=0_1,av:17,fget(1796381228/1796381080/1796381154)",
}


def _device(codename):
    return Device(device_type=codename, petkit_id=1, serial_number="SN")


def test_the_d4_report_yields_power_and_the_device_s_own_next_meal():
    state = parse_state_report("d4", D4_REPORT)
    assert state["adapterVoltage"] == 4.95
    assert state["batteryVoltage"] == 0.44
    assert state["batteryPower"] == 0          # 444 mV: compartment empty
    assert state["onBattery"] == 0
    assert state["devicePlanValid"] == 1
    when = datetime.fromisoformat(state["deviceNextMeal"]).timestamp()
    assert abs(when - (datetime.now().timestamp() + 108)) < 5


def test_no_planned_meal_clears_the_device_next_meal():
    report = {**D4_REPORT, "other": "valid:1,snxt:0,cntd:999999"}
    assert parse_state_report("d4", report)["deviceNextMeal"] is None


def test_an_absent_field_stays_absent():
    """These firmwares send a field only when it changed: absent is
    "unchanged", and a default would overwrite the real value."""
    state = parse_state_report("d4", {"ubat": 0, "feeding": 0})
    for key in ("adapterVoltage", "batteryVoltage", "batteryPower",
                "deviceNextMeal", "devicePlanValid"):
        assert key not in state


def test_the_d3_report_yields_its_own_sensors():
    state = parse_state_report("d3", D3_REPORT)
    assert state["batteryVoltage"] == 4.25
    assert state["batteryPower"] == 1
    assert state["adapterVoltage"] == 6.07
    assert state["petAtBowl"] == 1
    assert "deviceNextMeal" not in state       # the D3's `other` has no cntd


def test_both_transports_derive_the_same():
    assert normalize_property_params("d4", D4_REPORT)["adapterVoltage"] == 4.95


def test_other_models_are_untouched():
    assert "adapterVoltage" not in parse_state_report("d4sh", D4_REPORT)


@pytest.mark.parametrize("codename,flag,label", [
    ("d4", "blk_f", "Food outlet blocked"),
    ("d3", "falldown", "Device tipped over"),
    ("d3", "bowl", "Bowl missing"),
])
def test_error_flags_are_named(codename, flag, label):
    report = {"err": {flag: 1}}
    assert parse_state_report(codename, report)["errorMsg"] == label


def test_d3_defaults_carry_only_what_its_firmware_parses():
    settings = defaults.default_settings(_device("d3"))
    assert set(settings) <= codes.ESP32_FEEDER_SETTINGS["d3"]
    assert "surplusControl" not in settings


def test_d4_defaults_keep_the_factor():
    settings = defaults.default_settings(_device("d4"))
    assert settings["factor"] == 10
    assert set(settings) <= codes.ESP32_FEEDER_SETTINGS["d4"]


@pytest.mark.parametrize("codename,absent", [
    ("d4", {"surplus_level", "food_bowl_pct", "food_in_bowl", "amount_eaten", "eating"}),
    ("d3", {"surplus_level", "food_bowl_pct", "food_warn", "feed_sound", "food_replenished"}),
])
def test_controls_the_firmware_ignores_are_not_published_and_are_retracted(codename, absent):
    device = _device(codename)
    keys = {e.key for e in get_entities_for_device(device)}
    assert not keys & absent
    assert {e.key for e in get_excluded_entities(device)} == absent


@pytest.mark.parametrize("codename", ["d3", "d4"])
def test_call_pet_is_the_service_the_firmware_dispatches(codename):
    content = json.loads(_to_heartbeat_content(
        ALL_ACTIONS["call_pet"](_device(codename))[1]))
    assert content["type"] == "call_pet"
    assert content["payload"] == {}


def test_food_added_reaches_a_d4_as_its_own_service():
    content = json.loads(_to_heartbeat_content(
        ALL_ACTIONS["food_replenished"](_device("d4"))[1]))
    assert content["type"] == "added"
    assert content["payload"] == {"added": 1}


def test_other_feeders_keep_the_food_property_write():
    suffix, envelope = ALL_ACTIONS["food_replenished"](_device("d4sh"))
    assert envelope["params"] == {"food": 1}


def test_desiccant_reset_is_recorded_but_not_sent_to_an_esp32_feeder():
    device = _device("d4")
    entity = next(e for e in get_entities_for_device(device) if e.key == "reset_desiccant")
    assert handle_ha_command(device, entity, "PRESS") is None
    assert device.config["consumables"]["desiccant"]


def test_the_d3_bowl_full_controls_write_on_off_and_grams():
    device = _device("d3")
    by_key = {e.key: e for e in get_entities_for_device(device)}
    _, on = handle_ha_command(device, by_key["skip_when_bowl_full"], "ON")
    assert on["params"] == {"surplusControl": 1}
    _, grams = handle_ha_command(device, by_key["bowl_full_threshold"], "50")
    assert grams["params"] == {"surplus": 50}
