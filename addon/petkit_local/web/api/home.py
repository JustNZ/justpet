"""The Home tab: one card per device, the way an owner looks at it.

Everything here is a SELECTION from what the device detail already resolves --
the same entities, the same `value_path`s, the same `dig_path` -- so Home, the
device panel and Home Assistant can never show three different numbers. What
this module adds is only the choosing: which three values make the card, which
buttons are pressed daily, and which entity means "something needs you".

Labels are not chosen here. The panel translates by entity key and falls back
to the entity's own `name`, so a key this table does not know still renders.
"""
from __future__ import annotations

import time
from typing import Any

from aiohttp import web

from petkit_local.devices import feed_plan
from petkit_local.devices.base import Device
from petkit_local.devices.consumables import litter_level_known
from petkit_local.devices.state_tables import WORK_MODE_IDLE
from petkit_local.ha.categories import get_entities_for_device
from petkit_local.ha.commands import ALL_ACTIONS
from petkit_local.ha.entities.ble import get_ble_entities
from petkit_local.utils.const import device_display_name
from petkit_local.utils.dicts import dig_path
from petkit_local.web.api.devices import DESTRUCTIVE_ACTIONS, _state_doc
from petkit_local.web.api.feed_stats import device_feeds

#: The card's three values, best first; keys a model lacks are skipped.
TILES: dict[str, tuple[str, ...]] = {
    # Not `used_times`: a live T5 reported usedTimes 0 all day while its own
    # counter (`go_wc_cnt` in user.conf) stood at 9, so what the field counts is
    # unknown. Home shows the visits it recorded itself instead.
    "litter": ("litter_percent", "n50_durability", "n60_spray_days"),
    # The card leads with today's meals (`today`, from the event store); these
    # fill the rest. `food_low` is there because no feeder reports a level, only
    # "enough"/"low" (read per model, see the entity).
    "feeder": ("next_meal", "device_next_meal", "food_low", "food_lasts_until",
               "desiccant_days"),
    "fountain": ("water_lack", "filter_days", "filter_percent", "battery"),
    "purifier": ("liquid", "battery"),
    "w5": ("w5_water_missing", "w5_filter", "w5_running"),
    "ctw3": ("ctw3_water_lack", "ctw3_filter", "ctw3_battery"),
}
TILE_COUNT = 3
#: A tile shown only when the one it stands in for has no value. A D4 reports
#: its scheduler's own next meal (2.7.0, `other.cntd`), which is the answer
#: when the add-on holds no plan of its own -- and the same meal twice when it
#: does.
_STANDS_IN_FOR = {"device_next_meal": "next_meal"}
_ZERO_MEANS_NONE = frozenset({"daily_plan_amount"})

#: The buttons pressed daily. Everything else stays on the device page.
QUICK_ACTIONS: dict[str, tuple[str, ...]] = {
    "litter": ("cleaning_start", "deodorize", "light"),
    "feeder": ("feed",),
}

#: Device binary sensors that need the owner but are not a `problem` class:
#: a feeder on its batteries has lost mains power, and will stop when they do.
_ATTENTION_KEYS = frozenset({"on_battery"})

#: Accessory binary sensors that mean trouble but carry no `problem` class.
_BLE_PROBLEM_SUFFIXES = ("_water_lack", "_water_missing", "_filter_warn",
                         "_breakdown", "_low_battery")


def _kind(d: Device) -> str:
    if d.is_litter:
        return "litter"
    if d.is_feeder:
        return "feeder"
    if d.is_water_fountain:
        return "fountain"
    if d.is_purifier:
        return "purifier"
    return "other"


def _truthy(v: Any) -> bool:
    return v not in (None, "", 0, "0", False, "false", "off")


def _entity_view(e: Any, value: Any) -> dict[str, Any]:
    return {"key": e.key, "name": e.name, "component": e.component,
            "value": value, "unit": e.unit, "device_class": e.device_class,
            "options": e.options, "option_values": e.option_values}


def _problems(entities: list[Any], values: dict[str, Any], ble: bool) -> list[dict[str, Any]]:
    """What needs the owner: a fault message, or a problem sensor that is on."""
    out = []
    for e in entities:
        v = values.get(e.key)
        if e.component == "sensor" and e.key == "error" and isinstance(v, str) and v.strip():
            out.append(_entity_view(e, v))
        elif e.component == "binary_sensor" and _truthy(v) and (
                e.device_class == "problem" or e.key in _ATTENTION_KEYS
                or (ble and e.key.endswith(_BLE_PROBLEM_SUFFIXES))):
            out.append(_entity_view(e, v))
    return out


def _tiles(kind: str, entities: list[Any], values: dict[str, Any],
           skip: frozenset[str] = frozenset()) -> list[dict[str, Any]]:
    by_key = {e.key: e for e in entities}
    out = []
    for key in TILES.get(kind, ()):
        e = by_key.get(key)
        if key in skip:
            continue
        stands_for = _STANDS_IN_FOR.get(key)
        if stands_for and values.get(stands_for) is not None:
            continue
        # A value the device has never reported is not worth a third of a card.
        if e is None or values.get(key) is None:
            continue
        # A feeder with no plan plans 0 g a day; that is an absence, not a value.
        if key in _ZERO_MEANS_NONE and not values[key]:
            continue
        out.append(_entity_view(e, values[key]))
        if len(out) == TILE_COUNT:
            break
    return out


def _status(d: Device) -> str:
    """One word for the badge. The panel translates it."""
    if not d.online:
        return "offline"
    state = d.state or {}
    # One word for every kind of device: "online" unless it is busy. A litter
    # box used to say "ready" while everything else said "online", which read
    # as two different states.
    if d.is_litter:
        mode = state.get("workingState")
        if mode is not None and mode != WORK_MODE_IDLE:
            return "working"
        return "online"
    if d.is_feeder and _truthy(state.get("feeding")):
        return "feeding"
    return "online"


def device_card(d: Device) -> dict[str, Any]:
    entities = get_entities_for_device(d)
    doc = _state_doc(d)
    values = {e.key: dig_path(doc, e.value_path) for e in entities if e.value_path}
    kind = _kind(d)
    by_key = {e.key: e for e in entities}
    actions = [{"key": k, "name": by_key[k].name, "destructive": k in DESTRUCTIVE_ACTIONS}
               for k in QUICK_ACTIONS.get(kind, ()) if k in by_key and k in ALL_ACTIONS]
    return {
        "id": d.petkit_id, "ble": False, "kind": kind, "type": d.device_type,
        "name": d.label or device_display_name(d.device_type),
        "model": device_display_name(d.device_type),
        "named": bool(d.label),
        "online": d.online, "status": _status(d),
        "last_seen": max(d.last_heartbeat, d.last_state_report, d.last_seen, d.last_mqtt),
        "problems": _problems(entities, values, ble=False),
        "tiles": _tiles(kind, entities, values, skip=_unmeasured(d)),
        "actions": actions,
    }


def _unmeasured(d: Device) -> frozenset[str]:
    """Tiles this device reports but does not measure (`litter_level_known`)."""
    return frozenset() if not d.is_litter or litter_level_known(d) else frozenset({"litter_percent"})


async def _today_meals(d: Device, store: Any) -> dict[str, Any]:
    """`{meals, grams, estimated, last}` for a feeder, since local midnight."""
    feeds = await device_feeds(d, store, feed_plan.local_midnight(time.time(), 0))
    return {
        "meals": len(feeds),
        "grams": round(sum(f["grams"] or 0 for f in feeds), 1),
        "estimated": any(f["estimated"] for f in feeds),
        "last": feeds[-1]["ts"] if feeds else None,
    }


def accessory_card(dev: Any, parent: Device | None) -> dict[str, Any]:
    entities = get_ble_entities(dev.ble_type)
    values = {e.key: dig_path(dev.state, e.value_path) for e in entities if e.value_path}
    kind = str(dev.ble_type).lower()
    online = bool(parent and parent.online and dev.last_seen)
    return {
        "id": dev.petkit_id, "ble": True, "kind": "fountain", "type": dev.ble_type,
        "name": device_display_name(dev.ble_type),
        "model": device_display_name(dev.ble_type),
        "named": False,
        "parent_name": (parent.label or device_display_name(parent.device_type)) if parent else "",
        "online": online, "status": "online" if online else "offline",
        "last_seen": dev.last_seen,
        "problems": _problems(entities, values, ble=True),
        "tiles": _tiles(kind, entities, values),
        "actions": [],
    }


async def api_home(request: web.Request) -> web.Response:
    """`GET /api/home` -> `{"devices": [card, ...]}`, devices before accessories."""
    reg = request.app["registry"]
    ble = request.app.get("ble_registry")
    store = request.app.get("event_store")
    cards = []
    for d in reg.all():
        card = device_card(d)
        if d.is_feeder:
            card["today"] = await _today_meals(d, store)
        cards.append(card)
    if ble is not None:
        cards += [accessory_card(b, reg.get(b.link_with) if b.link_with else None)
                  for b in ble.all()]
    return web.json_response({"devices": cards})
