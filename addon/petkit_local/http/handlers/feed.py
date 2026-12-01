"""dev_feed_get — the feeder's scheduled meals.

A feeder dispenses on its own clock, from the schedule it fetches here; the
server is not in the loop at feeding time. So the answer must always be a
well-formed schedule — an unidentified device gets an empty-but-valid one rather
than an error, which leaves it dispensing nothing instead of retrying forever.

Everything below matches 21 real cloud responses captured from a D4SH on
2026-08-12 (proxy capture, `proxy_http.jsonl`):

* Meal times — ``t`` in ``schedule[].it[]`` — are SECONDS since local midnight
  (``n_46560`` fires at 12:56:00), not the minutes every other schedule on
  these devices counts. The ``n_`` id suffix is that same seconds value.
* ``latest[]`` lists the concrete feeds firing TODAY OR TOMORROW (local days),
  nothing further out: a Sunday meal polled on Wednesday is in ``schedule``
  but never in ``latest``. Each entry's ``t`` is a live countdown — seconds
  from now, floored, recomputed on every poll. Ids: ``s_YYYYMMDD_SSSSS`` is a
  concrete instance of a recurring meal (suffix = the meal's ``t``),
  ``d_YYYYMMDD_SSSSS`` a one-off deferred feed.
* ``nextTick`` is the countdown of the LAST ``latest`` entry — re-poll when
  the final listed feed has fired — and the constant 86340 when ``latest`` is
  empty (all five empty-schedule captures), i.e. try again in about a day.
"""
from __future__ import annotations

import json
import logging
import time

from aiohttp import web

from petkit_local.devices import feed_plan
from petkit_local.http.handlers._common import request_device
from petkit_local.events.codes import (FEED_SCHEDULE_AMOUNT_ENCODING,
                                       FEED_SCHEDULE_ESP32_SHAPE)
from petkit_local.utils.coerce import to_float, to_int

log = logging.getLogger(__name__)
#: What the cloud returns for ``nextTick`` when ``latest`` is empty — the
#: constant 86340 (23h59m) in every such capture, never a computed value.
_EMPTY_TICK = 86340
_EMPTY_GROUP = {"re": "1,2,3,4,5,6,7", "it": [], "itemJsonString": "[]"}

#: ``itemJsonString`` serialization matching the cloud byte-for-byte: keys in
#: alphabetical order (``a1``, ``a2``, ``id``, ``t``), no whitespace.
_ITEM_JSON = dict(separators=(",", ":"), sort_keys=True)


def _local_midnight(now: float, day_offset: int) -> float:
    """Local midnight ``day_offset`` days after the day containing ``now``.

    Re-localized through ``mktime`` rather than ``+ 86400`` — DST makes days
    23 and 25 hours long.
    """
    lt = time.localtime(now)
    return time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday + day_offset,
                        0, 0, 0, 0, 0, -1))


def migrate_minute_schedule(feed: dict) -> bool:
    """One-time repair of a schedule saved by the 2.0.0/2.0.1 panel.

    That editor stored meal ``t`` in MINUTES since midnight; the wire unit is
    SECONDS (confirmed against the cloud 2026-08-12), so a stored 1082 had the
    device feeding at 00:18 instead of 18:02. Every value the old editor could
    produce is below 1440, so a schedule whose meals ALL are — and that no
    current save has stamped ``v: 2`` — is minute data: convert, and rewrite
    each id to the cloud's ``n_<seconds>`` scheme. A post-fix schedule whose
    meals genuinely all fall before 00:24 carries the stamp and is left alone.
    """
    if feed.get("v") == 2:
        return False
    meals = [it for g in feed.get("schedule") or [] if isinstance(g, dict)
             for it in g.get("it") or [] if isinstance(it, dict)]
    feed["v"] = 2
    if not meals or any(not isinstance(it.get("t"), int)
                        or not 0 <= it["t"] < 1440 for it in meals):
        return False
    for it in meals:
        it["t"] *= 60
        it["id"] = f"n_{it['t']}"
    for g in feed.get("schedule") or []:
        if isinstance(g, dict) and "it" in g:
            g["itemJsonString"] = json.dumps(g["it"], **_ITEM_JSON)
    return True


def _build_latest(feed: dict, now: float) -> list[dict]:
    """Compute ``latest[]``: every feed firing today or tomorrow, local days.

    Both kinds land here — ``s_`` instances of recurring meals and ``d_``
    deferred feeds — sorted by countdown. ``t`` is ``floor(fire - now)``,
    which is why the cloud's countdowns keep landing on :59.

    The two-day window is what 21 captures show: meals four days out never
    appeared, a deferred feed 27 hours out (tomorrow evening) always did. A
    recurring meal can therefore appear twice, once per day, when both days
    match its weekdays — no capture contradicts it and the device re-polls
    after the last entry anyway (``nextTick``).

    Expired deferred feeds are pruned from ``feed`` as a side effect.
    """
    result = []
    cutoff = _local_midnight(now, 2)  # end of tomorrow

    for day_offset in (0, 1):
        day_start = _local_midnight(now, day_offset)
        # PetKit weekday: Sunday=1 .. Saturday=7; tm_wday: Monday=0.
        pk_wd = (time.localtime(day_start + 43200).tm_wday + 2) % 7 or 7
        date_str = time.strftime("%Y%m%d", time.localtime(day_start + 43200))
        for group in feed.get("schedule") or []:
            days = str(group.get("re", "")).split(",")
            if str(pk_wd) not in (d.strip() for d in days):
                continue
            for item in group.get("it") or []:
                t_secs = item.get("t", 0)
                fire = day_start + t_secs
                if not now < fire < cutoff:
                    continue
                result.append({
                    "id": f"s_{date_str}_{t_secs}",
                    "t": int(fire - now),
                    "a1": item.get("a1", 0),
                    "a2": item.get("a2", 0),
                })

    deferred = feed.get("deferred") or []
    remaining = []
    for d in deferred:
        fire_at = d.get("fire_at", 0)
        if fire_at <= now:
            continue
        remaining.append(d)
        if fire_at >= cutoff:
            continue  # kept for later, but not today-or-tomorrow yet
        result.append({
            "id": d.get("id", ""),
            "t": int(fire_at - now),
            "a1": d.get("a1", 0),
            "a2": d.get("a2", 0),
        })
    if len(remaining) != len(deferred):
        feed["deferred"] = remaining

    result.sort(key=lambda x: x["t"])
    return result


def _compute_next_tick(latest: list[dict]) -> int:
    """The cloud's rule, exact in all 21 captures: the LAST countdown, or the
    86340 constant when nothing is coming up."""
    if not latest:
        return _EMPTY_TICK
    return max(entry["t"] for entry in latest)


async def handle_feed_get(request: web.Request) -> web.Response:
    """Return the device's stored feeding schedule with live countdowns.

    Returns:
        ``{"result": {"schedule": [...], "nextTick": N, "latest": [...]}}``.
        Structure matches the real cloud's response 1:1.
    """
    device = request_device(request)

    if not device or not device.config.get("feed_schedule"):
        return web.json_response({
            "result": {
                "schedule": [_EMPTY_GROUP],
                "nextTick": _EMPTY_TICK,
                "latest": [],
            }
        })

    feed = device.config["feed_schedule"]
    if not isinstance(feed, dict):
        return web.json_response({"result": feed})

    if migrate_minute_schedule(feed):
        request.app["registry"].save()

    now = time.time()
    payload = build_feed_payload(feed, now, device.device_type)
    note_feed_fetch(device, payload, now, "HTTP")
    return web.json_response({"result": payload})


def note_feed_fetch(device, payload: dict, now: float, transport: str) -> None:
    """Remember and log that the device fetched its schedule.

    The one moment we can prove the device holds the plan, so it is what a
    missed-meal warning reports next to the miss: a plan never fetched and a
    plan fetched and ignored are different faults.
    """
    meals = sum(len(g.get("it") or []) for g in payload.get("schedule") or [])
    nxt = (payload.get("latest") or [None])[0]
    when = feed_plan.clock(now + nxt["t"]) if nxt else "none today/tomorrow"
    device.state["lastFeedFetch"] = feed_plan.iso(now)
    device.state["lastFeedFetchText"] = (
        f"{feed_plan.clock(now)} via {transport}, {meals} meal(s), next {when}")
    log.info("Feeder %s fetched its schedule via %s: %d meal(s), next %s "
             "(%d upcoming, nextTick %ss) - %s",
             feed_plan.device_name(device), transport, meals, when,
             len(payload.get("latest") or []), payload.get("nextTick"),
             feed_plan.describe_schedule(device.device_type,
                                         device.config.get("feed_schedule")))


def to_device_clock(groups: list, utc_offset: int) -> list[dict]:
    """Re-express local meal times on an ESP32 feeder's UTC day clock.

    A D3/D4 compares ``t`` with its own seconds-since-midnight, and that clock
    runs in UTC whatever timezone it signed up with: on 2026-12-01 a D3 and two
    D4s (Europe/Berlin, ``timezone=1.0``) stamped a manual feed at 06:31 local
    with ``"time": 19885`` (05:31 UTC), and both D4s, served a 06:30 meal,
    reported ``cntd`` counting down to 07:30 -- and fired nothing at 06:30.

    So ``t`` is shifted by the local UTC offset, and a meal pushed across
    midnight moves to the neighbouring weekday (06:30 Berlin stays Monday;
    00:30 Berlin on Monday is 23:30 UTC on Sunday). Groups are then rebuilt
    per weekday, so every day sits in exactly one group, meals newest-first,
    empty days last. Ids follow the new ``t`` (``n_<t>``), as the app's do.
    """
    per_day: dict[int, list[dict]] = {d: [] for d in range(1, 8)}
    for group in groups:
        if not isinstance(group, dict):
            continue
        days = {to_int(d, 0) for d in str(group.get("re", "")).split(",")} & set(per_day)
        for item in group.get("it") or []:
            t_local = to_int(item.get("t"), None) if isinstance(item, dict) else None
            if t_local is None:
                continue
            shift, t = divmod(t_local - utc_offset, 86400)
            moved = {**item, "t": t, "id": f"n_{t}"}
            for d in days:
                per_day[(d - 1 + shift) % 7 + 1].append(moved)
    buckets: dict[str, tuple[list[int], list[dict]]] = {}
    for day, items in per_day.items():
        items.sort(key=lambda m: m["t"], reverse=True)
        key = json.dumps(items, sort_keys=True)
        buckets.setdefault(key, ([], items))[0].append(day)
    ordered = sorted(buckets.values(), key=lambda b: (not b[1], b[0][0]))
    return [{"re": ",".join(map(str, days)), "it": items} for days, items in ordered]


def build_feed_payload(feed: dict, now: float, device_type: str,
                       *, include_item_json: bool = True) -> dict:
    """Encode stored portions for the device, shared by GET and live SET.

    Never scale the stored schedule: repeated polls/saves must not multiply
    amounts again. Deferred and recurring instances use the same encoding.
    """
    encoding = FEED_SCHEDULE_AMOUNT_ENCODING.get(device_type.lower())

    def wire_item(item: dict) -> dict:
        out = dict(item)
        if encoding:
            field, scale, _, _, _ = encoding
            if "a1" not in out and field in out:
                return out  # already wire-shaped, e.g. posted by the device
            # Stored amounts may be fractional (0.2 portion is `a=2`); the wire
            # holds a single byte, so round and clamp rather than wrap.
            amount = to_float(out.pop("a1", 0), 0.0)
            out[field] = max(0, min(255, round(amount * scale)))
            out.pop("a2", None)
        return out

    # Paused schedules and switched-off meals are panel intent, never fields
    # on the wire: what is served is only what is meant to fire.
    served = feed_plan.served_feed(feed)
    esp32 = (device_type or "").lower() in FEED_SCHEDULE_ESP32_SHAPE
    source = served.get("schedule", [_EMPTY_GROUP])
    if esp32:
        source = to_device_clock(source, time.localtime(now).tm_gmtoff)
    groups = []
    for group in source:
        items = [wire_item(item) for item in group.get("it", [])]
        if esp32:
            items.sort(key=lambda item: to_float(item.get("t"), 0.0), reverse=True)
        groups.append({"re": group.get("re", ""), "it": items})
    if esp32:
        covered = {d.strip() for g in groups for d in str(g["re"]).split(",")}
        rest = [str(d) for d in range(1, 8) if str(d) not in covered]
        if rest:
            groups.append({"re": ",".join(rest), "it": []})
    if include_item_json:
        for out in groups:
            out["itemJsonString"] = json.dumps(out["it"], **_ITEM_JSON)
    latest = [wire_item(item) for item in _build_latest(served, now)]
    if "deferred" in served and served["deferred"] != feed.get("deferred"):
        feed["deferred"] = served["deferred"]  # expired one-offs pruned
    return {"schedule": groups, "latest": latest,
            "nextTick": _compute_next_tick(latest)}
