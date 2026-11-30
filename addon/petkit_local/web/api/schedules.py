"""The schedule editors' one write endpoint, and what a valid schedule is.

Four shapes, one per `defaults.schedule_targets()` kind: a range list, a weekly
list, the litter box's timed jobs, and the feeder's meals. Each cleaner is
deliberately permissive about the CONTENT and strict about the SHAPE, because
the odd-looking values are the ones that came out of the real app.
"""
from __future__ import annotations

import datetime
import json
import logging
import time
from typing import Any

from aiohttp import web

from petkit_local.devices import defaults, feed_plan
from petkit_local.events import codes
from petkit_local.devices.base import encode_multi_range
from petkit_local.ha.commands import PROPERTY_SET_SUFFIX, make_mqtt_property_set
from petkit_local.ha.commands import apply_feed_profile as commands_apply_feed_profile
from petkit_local.ha.commands import set_feed_paused as commands_set_feed_paused
from petkit_local.http.handlers.feed import build_feed_payload
from petkit_local.utils.coerce import to_float, to_int
from petkit_local.utils.const import DEVICE_TYPES_FEEDER_DUAL
from petkit_local.web.api._common import _deliver, _device_or_404, _json_body


log = logging.getLogger(__name__)

#: Minutes in a day. A schedule range runs 0..1440 inclusive — 1440 is the end
#: of the day and appears in every "entire day" payload PetKit sends.
DAY_MINUTES = 24 * 60

#: Seconds in a day — the unit of a feeder meal's `t`, alone among the
#: schedule shapes (see `_clean_feed_schedule`).
DAY_SECONDS = 24 * 3600


def _clean_range_list(value: Any) -> list[list[int]] | None:
    """`[[start, end], ...]` in minutes, or None if it is not that.

    Deliberately permissive about the CONTENT and strict about the SHAPE. An
    end below its start crosses midnight and is normal; a one-minute window
    ([0, 1]) came straight out of the app; several windows at once are what the
    do-not-disturb capture contained. So nothing here sorts, merges, or drops a
    range for looking odd — the only rejections are values that are not minutes
    in a day, because those are the ones the firmware cannot mean.
    """
    if not isinstance(value, list):
        return None
    cleaned: list[list[int]] = []
    for pair in value:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            return None
        start, end = to_int(pair[0], None), to_int(pair[1], None)
        if start is None or end is None:
            return None
        if not (0 <= start <= DAY_MINUTES and 0 <= end <= DAY_MINUTES):
            return None
        cleaned.append([start, end])
    return cleaned


def _clean_weekly_list(value: Any) -> list[dict[str, Any]] | None:
    """`[{enable, rpt, time: [[s, e]]}]` — ranges plus weekdays and a switch.

    `rpt` is a comma-separated list of weekday numbers where SUNDAY IS 1
    (`events/codes.py::WEEKDAY_NAMES`). It is rebuilt from the parsed numbers
    rather than passed through, so a client cannot smuggle a string into a field
    the firmware splits on commas.
    """
    if not isinstance(value, list):
        return None
    cleaned: list[dict[str, Any]] = []
    for entry in value:
        if not isinstance(entry, dict):
            return None
        times = _clean_range_list(entry.get("time"))
        if times is None:
            return None
        days = []
        for part in str(entry.get("rpt", "")).split(","):
            day = to_int(part, None)
            if day is None or not (1 <= day <= 7):
                return None
            days.append(day)
        if not days:
            return None
        cleaned.append({
            "enable": int(bool(to_int(entry.get("enable", 1), 1))),
            "rpt": ",".join(str(d) for d in sorted(set(days))),
            "time": times,
        })
    return cleaned


def _clean_point_list(value: Any) -> list[dict[str, Any]] | None:
    """`[{id, repeats, time, type}]` — the litter box's timed jobs.

    ONE array carries both of them: `type` 0 is a cleaning and 1 a deodorizing,
    confirmed on a T5 whose array gained a `type: 1` entry when a periodic
    deodorizing time was added. An unrecognised `type` is kept as it is rather
    than rejected — the editor groups by it, and a value nobody has seen is not
    a reason to delete somebody's entry.
    """
    if not isinstance(value, list):
        return None
    cleaned: list[dict[str, Any]] = []
    for entry in value:
        if not isinstance(entry, dict):
            return None
        minute = to_int(entry.get("time"), None)
        kind = to_int(entry.get("type"), None)
        entry_id = to_int(entry.get("id"), None)
        if minute is None or kind is None or entry_id is None:
            return None
        if not 0 <= minute < DAY_MINUTES:
            return None
        days = []
        for part in str(entry.get("repeats", "")).split(","):
            day = to_int(part, None)
            if day is None or not (1 <= day <= 7):
                return None
            days.append(day)
        if not days:
            return None
        cleaned.append({
            "id": entry_id,
            "repeats": ",".join(str(d) for d in sorted(set(days))),
            "time": minute,
            "type": kind,
        })
    return cleaned


def _clean_feed_schedule(value: Any, device_type: str = "") -> dict[str, Any] | None:
    """`{schedule: [{re, it, itemJsonString}], nextTick, latest}` — the feeder's.

    The shape comes from a D4SH 867 `ctrl` (`pk_schmg_parse_schedule`), which
    reads `re` and `it` per group and `id`/`t`/`a1`/`a2` per meal; see
    `events/codes.py::FEED_SCHEDULE_ITEM_KEYS`. Unlike every other schedule
    here, a meal's `t` counts SECONDS since local midnight — the cloud's
    `n_46560` fires at 12:56:00 (D4SH capture, 2026-08-12) — and the id is the
    cloud's `n_<seconds>` scheme, regenerated whenever a client sends an int.

    `itemJsonString` is rebuilt from `it` rather than trusted: the real cloud
    sends both, they are the same list twice, and two copies of one value in one
    payload is exactly the pair that drifts. Key order in it is the cloud's —
    alphabetical. `nextTick` and `latest` are recomputed at serve time, and the
    `v: 2` stamp marks the schedule as seconds-based so the one-time minute
    migration (`feed.migrate_minute_schedule`) never touches a current save.
    """
    if not isinstance(value, dict):
        return None
    # Tenths of a portion where the wire can carry them (`codes.feed_amount_step`);
    # whole units everywhere else, as before.
    step = codes.feed_amount_step(device_type)
    groups_in = value.get("schedule")
    if not isinstance(groups_in, list):
        return None

    groups: list[dict[str, Any]] = []
    for group in groups_in:
        if not isinstance(group, dict):
            return None
        days = []
        for part in str(group.get("re", "")).split(","):
            day = to_int(part, None)
            if day is None or not (1 <= day <= 7):
                return None
            days.append(day)
        if not days:
            return None

        meals: list[dict[str, Any]] = []
        for meal in group.get("it") or []:
            if not isinstance(meal, dict):
                return None
            second_of_day = to_int(meal.get("t"), None)
            first = _clean_amount(meal.get("a1"), step)
            second = to_int(meal.get("a2"), 0)
            if second_of_day is None or first is None or second is None:
                return None
            if not 0 <= second_of_day < DAY_SECONDS:
                return None
            if not (0 <= first * (1 / step) <= 255 and 0 <= second <= 255):
                return None
            # Always the cloud's `n_<seconds>` scheme, derived from `t`: the
            # panel keeps a meal's id when its time is edited, which produced
            # `n_57600` firing at 07:00 (owner's D3, 2026-11-30). Every cloud
            # capture has id and time agreeing, so never send them apart.
            raw_id = f"n_{second_of_day}"
            cleaned_meal = {"id": raw_id, "t": second_of_day, "a1": first, "a2": second}
            # Switched off in the panel: stored, never served
            # (`feed_plan.served_feed`). Absent rather than 0 when on, so a
            # schedule saved before the switch existed stays byte-identical.
            if meal.get("off"):
                cleaned_meal["off"] = 1
            meals.append(cleaned_meal)

        groups.append({
            "re": ",".join(str(d) for d in sorted(set(days))),
            "it": meals,
            "itemJsonString": json.dumps(
                meals, separators=(",", ":"), sort_keys=True),
        })

    cleaned = dict(value)
    cleaned["schedule"] = groups
    cleaned["v"] = 2
    if cleaned.get("paused"):
        cleaned["paused"] = True
    else:
        cleaned.pop("paused", None)
    # Display-only: the panel's "1 portion ≈ N g". Never served to the device.
    if "gramsPerPortion" in value:
        gpp = to_float(value.get("gramsPerPortion"), None)
        if gpp is None or not 0 < gpp <= 1000:
            return None
        cleaned["gramsPerPortion"] = round(gpp, 1)
    return cleaned


def _clean_amount(value: Any, step: float) -> int | float | None:
    """A meal amount on the model's grid, or None if it is not a number.

    Whole units stay ints, so a schedule saved before fractions existed comes
    back byte-identical. A fraction is snapped to the step (0.1 portion) rather
    than refused: 0.30000000000000004 from a browser is 0.3, not an error.
    """
    if step >= 1:
        if isinstance(value, float) and not value.is_integer():
            return None
        return to_int(value, None)
    amount = to_float(value, None)
    if amount is None:
        return None
    amount = round(round(amount / step) * step, 3)
    return int(amount) if float(amount).is_integer() else amount


async def api_save_schedule(request: web.Request) -> web.Response:
    """Store one schedule and push it to the device.

    Body: `{"target": <field>, "value": <parsed JSON>}`, where `target` is one
    of the names `defaults.schedule_targets()` gave out. Anything else is refused
    rather than stored, so the panel cannot invent a field.

    The write goes to the device as `property.set`, which is how the real cloud
    does it — captured going through this add-on to a T5 on 2026-08-09. The two
    shapes on the wire are NOT the same and that is the trap:

      * a range field carries a JSON string that wraps its own key again
        (`encode_multi_range`),
      * `schedule` carries a plain JSON string of the array, no wrapper.

    Storing happens either way, because `dev_multi_config` and
    `dev_schedule_get` are what the device actually reads on its own clock; the
    push only saves it the wait. A feeding schedule is stored and NOT pushed:
    no capture shows the cloud writing one, and `dev_feed_get` serves it.
    """
    reg = request.app["registry"]
    hub = request.app["hub"]
    bridge = request.app["bridge"]
    d = _device_or_404(request)

    body = await _json_body(request)

    target = body.get("target")
    known = {t["target"]: t["kind"] for t in defaults.schedule_targets(d)}
    if target not in known:
        return web.json_response({"error": f"unknown schedule {target}"}, status=400)
    kind = known[target]
    raw = body.get("value")

    if kind == "feed":
        feed = _clean_feed_schedule(raw, d.device_type)
        if feed is None:
            return web.json_response({"error": "not a valid feeding schedule"}, status=400)
        # Deferred one-offs have their own endpoint; a schedule save from an
        # editor that never saw them must not delete them.
        old = d.config.get("feed_schedule")
        if "deferred" not in feed and isinstance(old, dict) and old.get("deferred"):
            feed["deferred"] = old["deferred"]
        d.config["feed_schedule"] = feed
        reg.save()
        return await push_feed_schedule(d, hub, bridge, "saved")

    cleaner = {"ranges": _clean_range_list, "weekly": _clean_weekly_list,
               "points": _clean_point_list}[kind]
    value = cleaner(raw)
    if value is None:
        return web.json_response(
            {"error": f"not a valid {kind} schedule"}, status=400)

    if kind == "points":
        d.config["schedule"] = value
        params = {"schedule": json.dumps(value, separators=(",", ":"))}
    else:
        d.config.setdefault("multi_config", {})[target] = value
        params = {target: encode_multi_range(target, value)}
    reg.save()

    return await _deliver(hub, bridge, d, PROPERTY_SET_SUFFIX,
                          make_mqtt_property_set(params))


async def api_deferred_feed(request: web.Request) -> web.Response:
    """Add or list deferred (one-off) feeds for a feeder.

    POST ``{"date": "2026-08-13", "time": "17:05", "a1": 0, "a2": 1}``
    adds a deferred feed. GET lists pending ones. DELETE with ``{sound_id}``
    in path removes one.

    The device picks this up on its next ``dev_feed_get`` poll, which the
    heartbeat ``feed_get:1`` command triggers immediately.
    """
    reg = request.app["registry"]
    hub = request.app["hub"]
    bridge = request.app["bridge"]
    d = _device_or_404(request)

    feed = d.config.setdefault("feed_schedule", {
        "schedule": [{"re": "1,2,3,4,5,6,7", "it": [], "itemJsonString": "[]"}],
    })
    deferred = feed.setdefault("deferred", [])

    if request.method == "GET":
        return web.json_response({"deferred": deferred})

    if request.method == "DELETE":
        try:
            feed_id = request.match_info["feed_id"]
        except KeyError:
            return web.json_response({"error": "missing feed_id"}, status=400)
        feed["deferred"] = [d2 for d2 in deferred if d2.get("id") != feed_id]
        reg.save()
        await push_feed_schedule(d, hub, bridge, "one-off feed removed")
        return web.json_response({"ok": True})

    body = await _json_body(request)
    date_str = body.get("date", "")
    time_str = body.get("time", "")
    # Same grid as a scheduled meal: grams on a D3, tenths of a portion on a
    # D4/D4H, whole portions per hopper on a Dual-Hopper.
    a1 = _clean_amount(body.get("a1", 0), codes.feed_amount_step(d.device_type))
    a2 = to_int(body.get("a2", 0), None)
    if a1 is None or a2 is None or a1 < 0 or a2 < 0 or a1 + a2 <= 0:
        return web.json_response({"error": "amount must be a positive number"}, status=400)

    try:
        dt = datetime.datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %H:%M")
        dt = dt.replace(tzinfo=datetime.timezone(
            datetime.timedelta(hours=d.timezone_offset)))
    except (ValueError, TypeError):
        return web.json_response({"error": "bad date/time"}, status=400)

    fire_at = dt.timestamp()
    if fire_at <= time.time():
        return web.json_response({"error": "time is in the past"}, status=400)

    secs_since_midnight = dt.hour * 3600 + dt.minute * 60 + dt.second
    feed_id = f"d_{dt.strftime('%Y%m%d')}_{secs_since_midnight}"

    if any(e.get("id") == feed_id for e in deferred):
        return web.json_response({"error": "there is already a one-off feed at that time"},
                                 status=400)
    entry = {"id": feed_id, "a1": a1, "a2": a2, "fire_at": fire_at}
    deferred.append(entry)
    deferred.sort(key=lambda e: to_float(e.get("fire_at"), 0) or 0)
    reg.save()

    await push_feed_schedule(d, hub, bridge, "one-off feed added")
    return web.json_response({"ok": True, "feed": entry})


async def api_feed_plan(request: web.Request) -> web.Response:
    """GET the live plan (next meal, missed-meal state); POST ``{"paused": bool}``.

    Pausing keeps every stored meal and serves the device none of them, so
    switching back on restores the plan exactly. One-off feeds still fire.
    """
    d = _device_or_404(request)
    if not d.is_feeder:
        return web.json_response({"error": "not a feeder"}, status=400)
    if request.method == "GET":
        return web.json_response(feed_plan.plan_state(d))
    body = await _json_body(request)
    if not isinstance(body.get("paused"), bool):
        return web.json_response({"error": "paused must be true or false"}, status=400)
    await set_feed_paused(request.app, d, body["paused"])
    return web.json_response({"ok": True, **feed_plan.plan_state(d)})


async def set_feed_paused(app, d, paused: bool) -> None:
    """Pause or resume a feeder's recurring meals; the HA switch does the same
    through `ha/commands.py::set_feed_paused`."""
    suffix, envelope = commands_set_feed_paused(d, paused)
    app["registry"].save()
    await _deliver(app["hub"], app["bridge"], d, suffix, envelope)
    publisher = app.get("ha_publisher")
    if publisher is not None:
        await publisher.publish_state(d)


async def api_copy_feed_schedule(request: web.Request) -> web.Response:
    """POST ``{"to": <device id>}``: give another feeder this one's meals.

    Only between feeders that count meals in the same unit -- grams on a D3
    are not portions on a D4, and converting would rest on a guessed
    grams-per-portion. A Dual-Hopper's second hopper has nowhere to go on a
    single-hopper feeder, so that copy is refused too. The target keeps its
    own one-off feeds and its own grams-per-portion.
    """
    reg = request.app["registry"]
    src = _device_or_404(request)
    body = await _json_body(request)
    dst = reg.get(to_int(body.get("to"), 0) or 0)
    if dst is None or not dst.is_feeder or not src.is_feeder or dst is src:
        return web.json_response({"error": "pick another feeder"}, status=400)
    if (codes.feed_amount_unit(src.device_type) != codes.feed_amount_unit(dst.device_type)
            or (src.device_type in DEVICE_TYPES_FEEDER_DUAL)
            != (dst.device_type in DEVICE_TYPES_FEEDER_DUAL)):
        return web.json_response(
            {"error": f"a {src.device_type.upper()} schedule cannot be copied to a "
                      f"{dst.device_type.upper()} - they count meals differently"},
            status=400)
    feed = src.config.get("feed_schedule")
    if not isinstance(feed, dict):
        return web.json_response({"error": "this feeder has no schedule"}, status=400)
    copied = {k: v for k, v in feed.items() if k not in ("deferred", "gramsPerPortion")}
    cleaned = _clean_feed_schedule(json.loads(json.dumps(copied)), dst.device_type)
    if cleaned is None:
        return web.json_response({"error": "the schedule does not fit the target"},
                                 status=400)
    old = dst.config.get("feed_schedule") if isinstance(
        dst.config.get("feed_schedule"), dict) else {}
    for keep in ("deferred", "gramsPerPortion"):
        if keep in old:
            cleaned[keep] = old[keep]
    dst.config["feed_schedule"] = cleaned
    reg.save()
    return await push_feed_schedule(
        dst, request.app["hub"], request.app["bridge"],
        f"copied from {feed_plan.device_name(src)}")


async def push_feed_schedule(d, hub, bridge, why: str) -> web.Response:
    """Tell the device its schedule changed, by every route it might listen on.

    A `feed_get` heartbeat command makes an HTTP device re-fetch
    `dev_feed_get`; a `property.set{feed}` reaches one on MQTT directly. Both,
    always, because which one a model obeys is not settled for every feeder.
    """
    feed = d.config.get("feed_schedule") or {}
    _push_feed_get(d, hub, bridge, feed)
    wire = build_feed_payload(feed, time.time(), d.device_type, include_item_json=False)
    log.info("Feeding schedule %s for %s: %s", why, feed_plan.device_name(d),
             feed_plan.describe_schedule(d.device_type, feed))
    mqtt_cmd = make_mqtt_property_set(
        {"feed": json.dumps(wire, separators=(",", ":"))})
    return await _deliver(hub, bridge, d, PROPERTY_SET_SUFFIX, mqtt_cmd)


def _push_feed_get(d, hub, bridge, feed):
    """Queue feed_get:1 heartbeat + MQTT property.set{feed}."""
    d.command_queue.append({"msgType": 1, "payload": {"feed_get": "1"},
                            "timestamp": int(time.time())})


async def api_feed_profiles(request: web.Request) -> web.Response:
    """Saved feeding plans ("Normal", "Diet", "Holiday").

    POST ``{"action": "save"|"apply"|"delete", "name": str}``. Saving copies
    the live meals (pause and one-off feeds are not part of a profile); applying
    replaces the live meals and pushes them; HA's `Feeding Profile` select is
    re-announced whenever the list changes, because its options ARE the list.
    """
    reg = request.app["registry"]
    d = _device_or_404(request)
    if not d.is_feeder:
        return web.json_response({"error": "not a feeder"}, status=400)
    if request.method == "GET":
        return web.json_response({"profiles": sorted(feed_plan.profiles(d)),
                                  "active": feed_plan.active_profile(d)})
    body = await _json_body(request)
    action = body.get("action")
    name = feed_plan.clean_profile_name(body.get("name"))
    if not name:
        return web.json_response({"error": "give the profile a name"}, status=400)
    saved = d.config.setdefault("feed_profiles", {})
    publisher = request.app.get("ha_publisher")

    if action == "save":
        if name not in saved and len(saved) >= feed_plan.PROFILES_MAX:
            return web.json_response(
                {"error": f"at most {feed_plan.PROFILES_MAX} profiles"}, status=400)
        feed = d.config.get("feed_schedule") or {}
        saved[name] = {"schedule": [
            {"re": g.get("re", ""), "it": json.loads(json.dumps(g.get("it") or []))}
            for g in feed.get("schedule") or [] if isinstance(g, dict)]}
        feed["profile"] = name
        d.config["feed_schedule"] = feed
        reg.save()
        log.info("Feeding profile %r saved for %s", name, feed_plan.device_name(d))
        if publisher is not None:
            await publisher.publish_discovery(d)
            await publisher.publish_state(d)
        return web.json_response({"ok": True, "profiles": sorted(saved)})

    if name not in saved:
        return web.json_response({"error": f"no profile named {name!r}"}, status=400)

    if action == "delete":
        del saved[name]
        reg.save()
        if publisher is not None:
            if not saved:
                # The select goes away with its last option; retract it in HA.
                await publisher.unpublish_entity(d, "select", "feeding_profile")
            await publisher.publish_discovery(d)
            await publisher.publish_state(d)
        return web.json_response({"ok": True, "profiles": sorted(saved)})

    if action == "apply":
        suffix, envelope = commands_apply_feed_profile(d, name)
        reg.save()
        if publisher is not None:
            await publisher.publish_state(d)
        return await _deliver(request.app["hub"], request.app["bridge"], d, suffix, envelope)

    return web.json_response({"error": "action must be save, apply or delete"}, status=400)
