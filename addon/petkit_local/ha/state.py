"""Shared entity-facing state interpretation for HA and the web panel.

Keep wire values intact: `food` is a model-specific enum, not a problem bit.
Derive the problem indication from the current state at read time, so persisted
reports are corrected immediately without waiting for another device report.
"""
from __future__ import annotations

from typing import Any

from petkit_local.devices.base import Device


def entity_state(device: Device) -> dict[str, Any]:
    """Return telemetry plus interpreted values, without modifying telemetry."""
    state = dict(device.state or {})
    if device.is_feeder:
        value = state.get("food")
        if isinstance(value, str):
            value = value.strip()
            value = {"0": 0, "1": 1, "2": 2}.get(value)
        # D3: 0/1 are low, 2 is sufficient. Other single-hopper feeders:
        # 0 is low, 1/2 are sufficient. Matches the reference integration's
        # binary_sensor.py (Jezza34000/homeassistant_petkit). Full D3 `food=2`
        # (1.462) and D4 `food=1` (1.302) confirmed by the owner, 2026-12-03.
        # Unknown, malformed and absent values must never become a low alert.
        known = not isinstance(value, bool) and value in (0, 1, 2)
        state["foodLow"] = (
            int(value < 2 if device.device_type == "d3" else value == 0)
            if known else None
        )
    return state
