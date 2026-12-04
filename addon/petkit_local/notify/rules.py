"""Which conditions are worth a push, read from what Home Assistant already shows.

A notification must never disagree with the entity it is about, so nothing
here measures anything of its own. Each rule reads the same state document an
entity reads (`HAPublisher.state_document`, a pet's health signs, a BLE
accessory's state) through the same `EntityDef.value_path`:

* every `binary_sensor` with `device_class="problem"` -- the set HA itself
  calls a problem: water missing, filter worn, waste bin full, food low or
  blocked, a missed meal, a fountain breakdown, a pet health sign;
* the `error` sensor, which `state_parsers` leaves as an empty string while
  the device reports no fault;
* the consumable countdowns, which have no problem sensor of their own: due
  when they reach zero;
* a device the watchdog has had offline for a while (`watch.OFFLINE_HOLD`).

Pure functions: no I/O, no clock, so the tests drive them with plain dicts.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable

from petkit_local.utils.dicts import dig_path

HEALTH = "health"
FAULT = "fault"
CARE = "care"
CATEGORIES = (HEALTH, FAULT, CARE)

#: Pet health signs (`ha/entities/pet.py`, `events/pet_health.py`).
HEALTH_KEYS = frozenset({"weight_loss", "no_visit", "frequent_visits", "soft_stool"})

#: Problems that mean something broke rather than something ran out. Every
#: other problem sensor is maintenance: refill, replace, empty.
FAULT_KEYS = frozenset({"w5_breakdown", "ctw3_breakdown", "food_blocked", "meal_missed"})

#: Countdowns in days, due at zero. The fountain cleaning reminder is per
#: accessory family (`ha/entities/ble.py::_fountain_care_entities`).
COUNTDOWN_KEYS = frozenset({"desiccant_days", "n50_durability", "n60_spray_days",
                            "w5_clean_days", "ctw3_clean_days"})

ERROR_KEY = "error"
OFFLINE = "offline"


@dataclass(frozen=True)
class Alert:
    """One condition that is on right now, for one device or pet."""

    #: `petkit_12` / `petkit_pet_3` -- the HA device identifier the app maps
    #: back to its screen.
    ident: str
    #: The entity key it comes from, or `offline`.
    rule: str
    category: str
    #: Free text the device supplied (an error message), else empty.
    detail: str = ""

    @property
    def key(self) -> str:
        return f"{self.ident}:{self.rule}"


def category_of(rule: str) -> str:
    if rule in HEALTH_KEYS:
        return HEALTH
    if rule in FAULT_KEYS or rule in (ERROR_KEY, OFFLINE):
        return FAULT
    return CARE


def _truthy(value: Any) -> bool | None:
    """A problem sensor's value as HA reads it; None when unknown.

    The device spells "on" as True, 1 or "1" depending on the transport; an
    absent value is unknown, never "off" -- reading it as off would clear an
    alert and send it again on the next report.
    """
    if value is None:
        return None
    if isinstance(value, str):
        v = value.strip().lower()
        if v in ("", "none", "null", "unknown"):
            return None
        return v not in ("0", "false", "off", "no")
    return bool(value)


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


@dataclass(frozen=True)
class Reading:
    """What one subject's document says: the alerts that are on, and the
    rules it had a value for at all. A rule with no value keeps whatever it
    was, so a report that happens to lack a key does not end an alert."""

    on: tuple[Alert, ...]
    known: frozenset[str]


def evaluate(ident: str, entities: Iterable[Any], doc: dict[str, Any]) -> Reading:
    """The alerts `doc` raises for `ident`, judged entity by entity.

    `entities` are `EntityDef`s (or anything with `component`, `key`,
    `device_class` and `value_path`).
    """
    on: list[Alert] = []
    known: set[str] = set()
    for e in entities:
        key = e.key
        if e.component == "binary_sensor" and e.device_class == "problem":
            state = _truthy(dig_path(doc, e.value_path))
            if state is None:
                continue
            known.add(key)
            if state:
                on.append(Alert(ident, key, category_of(key)))
        elif e.component == "sensor" and key == ERROR_KEY:
            raw = dig_path(doc, e.value_path)
            if raw is None:
                continue
            known.add(key)
            text = str(raw).strip()
            if text and text.lower() not in ("0", "none", "normal", "ok"):
                on.append(Alert(ident, key, FAULT, detail=text[:120]))
        elif e.component == "sensor" and key in COUNTDOWN_KEYS:
            days = _number(dig_path(doc, e.value_path))
            if days is None:
                continue
            known.add(key)
            if days <= 0:
                on.append(Alert(ident, key, CARE))
    return Reading(tuple(on), frozenset(known))
