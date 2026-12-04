"""A fountain's cleaning reminder: kept by the add-on, never sent to the fountain.

Pins the countdown (rounded up, never negative, unknown until the first
"cleaned"), the clamped interval, that both live in the persisted `config`,
and that the HA command path handles them without a parent device or a frame.
"""
from __future__ import annotations

from types import SimpleNamespace

from petkit_local.devices.ble import BLEDevice, BLERegistry
from petkit_local.devices.ble.care import (
    CLEAN_INTERVAL_DEFAULT_DAYS, apply_fountain_care, handle_local_command,
)
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.ha.command_router import CommandRouter
from petkit_local.ha.entities.ble import get_ble_entities

DAY = 86400.0
T0 = 1_800_000_000.0


def _ctw3() -> BLEDevice:
    return BLEDevice(ble_type="ctw3", petkit_id=900, mac="aa:bb:cc:dd:ee:01", link_with=0)


def test_unknown_until_first_cleaned_then_a_full_interval():
    dev = _ctw3()
    apply_fountain_care(dev, now=T0)
    assert dev.state["care"] == {"cleanIntervalDays": CLEAN_INTERVAL_DEFAULT_DAYS,
                                 "cleanedAt": None, "cleanLeftDays": None}

    assert handle_local_command(dev, "ctw3_mark_cleaned", 0, now=T0)
    assert dev.state["care"]["cleanLeftDays"] == CLEAN_INTERVAL_DEFAULT_DAYS
    assert dev.config["cleaned_at"] == T0


def test_the_countdown_rounds_up_and_stops_at_zero():
    dev = _ctw3()
    handle_local_command(dev, "ctw3_mark_cleaned", 0, now=T0)
    apply_fountain_care(dev, now=T0 + 2.5 * DAY)
    assert dev.state["care"]["cleanLeftDays"] == 5   # 4.5 days left -> 5
    apply_fountain_care(dev, now=T0 + 30 * DAY)
    assert dev.state["care"]["cleanLeftDays"] == 0


def test_the_interval_is_clamped_and_moves_the_countdown():
    dev = _ctw3()
    handle_local_command(dev, "ctw3_mark_cleaned", 0, now=T0)
    assert handle_local_command(dev, "ctw3_clean_interval", 14, now=T0)
    assert dev.state["care"] == {"cleanIntervalDays": 14, "cleanedAt": int(T0),
                                 "cleanLeftDays": 14}
    handle_local_command(dev, "ctw3_clean_interval", 999, now=T0)
    assert dev.config["clean_interval_days"] == 60
    handle_local_command(dev, "ctw3_clean_interval", 0, now=T0)
    assert dev.config["clean_interval_days"] == 1


def test_only_fountains_and_only_care_keys_are_handled_locally():
    assert not handle_local_command(_ctw3(), "ctw3_reset_filter", 0)
    k3 = BLEDevice(ble_type="k3", petkit_id=901, mac="aa:bb:cc:dd:ee:02")
    assert not handle_local_command(k3, "k3_mark_cleaned", 0)


def test_the_stamp_survives_a_round_trip_through_storage():
    dev = _ctw3()
    handle_local_command(dev, "ctw3_mark_cleaned", 0, now=T0)
    handle_local_command(dev, "ctw3_clean_interval", 10, now=T0)
    again = BLEDevice.from_dict(dev.to_dict())
    assert again.config["cleaned_at"] == T0
    assert again.config["clean_interval_days"] == 10


def test_both_fountain_families_publish_the_three_entities():
    for ble_type, prefix in (("ctw3", "ctw3"), ("w5", "w5")):
        keys = {e.key for e in get_ble_entities(ble_type)}
        assert {f"{prefix}_clean_days", f"{prefix}_mark_cleaned",
                f"{prefix}_clean_interval"} <= keys


class _Publisher:
    def __init__(self):
        self.published = []

    async def publish_ble_state(self, dev):
        self.published.append(dict(dev.state.get("care") or {}))


async def test_ha_marks_it_cleaned_without_a_parent_or_a_frame(tmp_path):
    ble = BLERegistry(tmp_path / "ble.json")
    dev = ble.register(ble_type="ctw3", petkit_id=900, mac="aa:bb:cc:dd:ee:01", link_with=0)
    pub = _Publisher()
    router = CommandRouter(pub, DeviceRegistry(), ble)
    router.set_entities(dev.petkit_id, get_ble_entities("ctw3"))

    await router.handle_command(SimpleNamespace(
        topic=f"petkit-local/{dev.petkit_id}/cmd/ctw3_mark_cleaned",
        payload=b"ctw3_mark_cleaned"))

    assert dev.config.get("cleaned_at")
    assert pub.published and pub.published[-1]["cleanLeftDays"] == CLEAN_INTERVAL_DEFAULT_DAYS
