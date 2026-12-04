"""A fountain's cleaning schedule, which is ours to keep rather than the device's.

A fountain asks to be taken apart and cleaned every week or so -- pump, tray,
tank -- and nothing in either BLE protocol knows about it: the frames carry a
filter percentage and a water-low flag, never a cleaning date. PetKit's app
keeps that reminder in the account, like the N50's replacement date
(`devices/state_tables.py`). Being the cloud means keeping it here.

So the date someone last cleaned it lives in the accessory's persisted
`config` (`ble_devices.json`), with the interval beside it, and the days left
are recomputed every time the accessory's state is published -- the countdown
moves with the calendar, not with the fountain's next frame. Neither the
button nor the interval ever reaches the fountain.
"""
from __future__ import annotations

import math
import time
from typing import Any

from petkit_local.utils.coerce import to_float, to_int

#: The fountains: CTW3 and the W5-protocol family. Spelled out rather than
#: imported from `devices.ble` to keep this module free of that package's
#: import graph.
FOUNTAIN_BLE_TYPES = frozenset({"ctw3", "w5", "w4", "ctw2"})

#: A week: the usual advice for taking a fountain apart and cleaning it. A
#: default only -- the interval is the owner's to set (`<prefix>_clean_interval`).
CLEAN_INTERVAL_DEFAULT_DAYS = 7
CLEAN_INTERVAL_MIN_DAYS = 1
CLEAN_INTERVAL_MAX_DAYS = 60

#: Keys inside `BLEDevice.config`.
CLEANED_AT = "cleaned_at"
CLEAN_INTERVAL = "clean_interval_days"

#: The section of `BLEDevice.state` the care entities read (`care.*`).
CARE_SECTION = "care"

#: Entity key suffixes; the full key is `<prefix>_<suffix>` (`ctw3_`, `w5_`).
MARK_CLEANED = "mark_cleaned"
CLEAN_INTERVAL_KEY = "clean_interval"


def local_keys(prefix: str) -> frozenset[str]:
    """The settable care entity keys for one family -- handled here, never framed."""
    return frozenset({f"{prefix}_{MARK_CLEANED}", f"{prefix}_{CLEAN_INTERVAL_KEY}"})


def is_fountain(ble_type: str) -> bool:
    return ble_type in FOUNTAIN_BLE_TYPES


def clean_interval(config: dict[str, Any]) -> int:
    """The configured interval in days, clamped; the default when unset."""
    days = to_int(config.get(CLEAN_INTERVAL), None)
    if days is None:
        return CLEAN_INTERVAL_DEFAULT_DAYS
    return max(CLEAN_INTERVAL_MIN_DAYS, min(CLEAN_INTERVAL_MAX_DAYS, days))


def apply_fountain_care(ble_dev: Any, now: float | None = None) -> None:
    """Fill `state["care"]` from the stamp in `config`.

    `cleanLeftDays` stays None until the first "cleaned" -- an unknown date is
    not "due", and inventing one would put every new fountain on a countdown it
    never started.
    """
    if not is_fountain(ble_dev.ble_type):
        return
    interval = clean_interval(ble_dev.config)
    cleaned_at = to_float(ble_dev.config.get(CLEANED_AT), None)
    left = None
    if cleaned_at:
        # Rounded UP like the consumables (`consumables._days_left_from_reset`):
        # cleaned a second ago is a full interval left, not one day less.
        remaining = cleaned_at + interval * 86400 - (now if now is not None else time.time())
        left = max(0, math.ceil(remaining / 86400))
    ble_dev.state[CARE_SECTION] = {
        "cleanIntervalDays": interval,
        "cleanedAt": int(cleaned_at) if cleaned_at else None,
        "cleanLeftDays": left,
    }


def handle_local_command(ble_dev: Any, key: str, value: int,
                         now: float | None = None) -> bool:
    """Apply a care command that never leaves the add-on. False if `key` is not one.

    `<prefix>_mark_cleaned` stamps now; `<prefix>_clean_interval` stores the
    interval (clamped). Either way the countdown is refreshed at once, so the
    caller only has to persist and publish.
    """
    if not is_fountain(ble_dev.ble_type):
        return False
    if key.endswith(f"_{MARK_CLEANED}"):
        ble_dev.config[CLEANED_AT] = float(now if now is not None else time.time())
    elif key.endswith(f"_{CLEAN_INTERVAL_KEY}"):
        ble_dev.config[CLEAN_INTERVAL] = max(
            CLEAN_INTERVAL_MIN_DAYS, min(CLEAN_INTERVAL_MAX_DAYS, int(value)))
    else:
        return False
    apply_fountain_care(ble_dev, now)
    return True
