"""Hopper enums must agree across the panel, HA and problem notifications."""
import pytest
from jinja2 import Template

from petkit_local.devices.base import Device
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.devices.state_parsers import parse_state_report
from petkit_local.ha.categories import get_entities_for_device
from petkit_local.ha.discovery import build_discovery_payload
from petkit_local.ha.publisher import HAPublisher
from petkit_local.ha.state import entity_state
from petkit_local.web.api.devices import _state_doc
from petkit_local.web.api.home import device_card


@pytest.mark.parametrize("dtype,food,low", [
    ("d3", 0, True), ("d3", 1, True), ("d3", 2, False),
    ("d4", 0, True), ("d4", 1, False), ("d4", 2, False),
    ("d3", "2", False), ("d4", "1", False), ("d4", "0", True),
])
def test_model_specific_hopper_levels_agree_in_home_panel_and_ha(dtype, food, low):
    d = Device(device_type=dtype, petkit_id=1, serial_number="SN")
    # Includes the owner's full D3 (1.462, food=2) and D4 (1.302, food=1).
    d.state = parse_state_report(dtype, {"food": food, "door": 0, "feeding": 0})
    raw = dict(d.state)
    entity = next(e for e in get_entities_for_device(d) if e.key == "food_low")
    discovery = build_discovery_payload(
        entity=entity, device_id=1, device_type=dtype, device_name="Feeder",
        serial_number="SN", state_topic="test/state",
    )
    # Entity identity stays stable so existing notification automations survive.
    assert discovery["unique_id"] == "petkit_1_food_low"
    template = Template(discovery["value_template"])
    pub = HAPublisher(DeviceRegistry(), {})
    for doc in (_state_doc(d), pub._build_state(d)):
        assert doc["state"]["food"] == food
        assert doc["state"]["foodLow"] == int(low)
        assert template.render(value_json=doc) == ("ON" if low else "OFF")
    assert any(p["key"] == "food_low" for p in device_card(d)["problems"]) is low
    assert d.state == raw  # interpreting an entity must not rewrite wire telemetry


@pytest.mark.parametrize("food", [None, -1, 3, 1.5, "unknown", "", [], {}, True])
def test_unrecognised_levels_neither_alert_nor_claim_food_is_sufficient(food):
    d = Device(device_type="d3", petkit_id=1, serial_number="SN")
    d.state = {"food": food}
    assert entity_state(d)["foodLow"] is None
    assert not any(p["key"] == "food_low" for p in device_card(d)["problems"])
    entity = next(e for e in get_entities_for_device(d) if e.key == "food_low")
    discovery = build_discovery_payload(
        entity=entity, device_id=1, device_type="d3", device_name="Feeder",
        serial_number="SN", state_topic="test/state",
    )
    template = Template(discovery["value_template"])
    assert template.render(value_json=_state_doc(d)) == "None"
    assert template.render(value_json={"state": {}}) == "None"


def test_existing_report_is_reinterpreted_when_hopper_is_refilled():
    d = Device(device_type="d4", petkit_id=1, serial_number="SN")
    d.state = {"food": 0}
    assert entity_state(d)["foodLow"] == 1
    d.state["food"] = 1
    assert entity_state(d)["foodLow"] == 0
    d.state.pop("food")
    assert entity_state(d)["foodLow"] is None


def test_dual_hopper_entities_keep_their_own_readings():
    d = Device(device_type="d4sh", petkit_id=1, serial_number="SN")
    d.state = {"food1": 2, "food2": 0}
    entities = {e.key: e.value_path for e in get_entities_for_device(d)}
    assert "food_low" not in entities
    assert entities["hopper1_level"] == "state.food1"
    assert entities["hopper2_level"] == "state.food2"
    assert _state_doc(d)["state"]["food1"] == 2
