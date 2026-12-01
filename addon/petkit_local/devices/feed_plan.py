"""What a feeder's stored schedule means in time.

The device dispenses on its own clock from what `dev_feed_get` served it, so
the server is not in the loop at feeding time -- and that is exactly why a meal
that never happens is invisible unless somebody compares the plan with what
the device reported. This module is that comparison, plus the two things an
owner needs to change about a plan without deleting it:

* ``paused`` on the stored schedule: the device is served NO recurring meals,
  the stored ones stay. One-off (deferred) feeds still fire -- each was asked
  for explicitly, for a specific date.
* ``off`` on a single meal: that meal is left out of what is served.

Both are panel-side intent and never reach the wire as fields: `served_feed`
removes what they switch off, and the device only ever sees the meals that are
meant to fire.

Days are cut at LOCAL midnight and re-localized through ``mktime`` rather than
``+ 86400`` -- the same clock `http/handlers/feed.py` builds ``latest`` on,
so "next meal" here and the countdowns served to the device cannot disagree.

Pure functions plus `check_missed`, which only reads and writes
``device.state``; no I/O, so the HA side and the panel both call it freely.
"""
from __future__ import annotations

import asyncio
import copy
import json
import logging
import time
from datetime import datetime, timezone
from typing import Any

from petkit_local.events import codes
from petkit_local.utils.coerce import to_float, to_int

log = logging.getLogger(__name__)

#: How long after a meal's time a dispense report may still arrive. A feed
#: cycle takes seconds; ten minutes covers a slow HTTP device posting its event
#: late without leaving a real miss unreported for long.
MISSED_GRACE = 10 * 60

#: How EARLY a dispense may be and still count for a meal. localkit measured
#: ESP32 feeders firing ~6 s ahead; five minutes also covers a device clock
#: that drifted.
EARLY_TOLERANCE = 5 * 60

#: Dispense timestamps kept per device -- far more than any day's meals.
RECENT_FEEDS_KEEP = 40

#: Never judge a meal further back than this, however long the watcher slept.
MAX_LOOKBACK = 6 * 3600


def local_midnight(now: float, day_offset: int = 0) -> float:
    """Local midnight ``day_offset`` days after the day containing ``now``."""
    lt = time.localtime(now)
    return time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday + day_offset,
                        0, 0, 0, 0, 0, -1))


def petkit_weekday(day_start: float) -> int:
    """PetKit's weekday for a local day: Sunday is 1, Saturday 7."""
    return (time.localtime(day_start + 43200).tm_wday + 2) % 7 or 7


def is_paused(feed: Any) -> bool:
    return isinstance(feed, dict) and bool(feed.get("paused"))


def meal_enabled(meal: Any) -> bool:
    return isinstance(meal, dict) and not meal.get("off")


def served_feed(feed: dict) -> dict:
    """The stored schedule as the device should see it.

    A paused schedule keeps its groups (and weekdays) with no meals in them;
    a switched-off meal is dropped. Everything else -- ids, amounts,
    ``deferred`` -- is passed through untouched for the encoder.
    """
    out = copy.deepcopy(feed)
    paused = is_paused(feed)
    for group in out.get("schedule") or []:
        if not isinstance(group, dict):
            continue
        meals = group.get("it") or []
        group["it"] = [] if paused else [
            {k: v for k, v in m.items() if k != "off"}
            for m in meals if meal_enabled(m)]
    out.pop("paused", None)
    return out


def occurrences(feed: Any, start: float, end: float) -> list[dict[str, Any]]:
    """Every meal the device should fire in ``[start, end)``, oldest first.

    Recurring meals honour ``paused`` and ``off``; deferred ones fire
    regardless. Each entry: ``{fire, t, a1, a2, id, kind}`` where ``kind`` is
    ``"meal"`` or ``"once"``.
    """
    if not isinstance(feed, dict) or end <= start:
        return []
    found: list[dict[str, Any]] = []
    if not is_paused(feed):
        offset = 0
        day = local_midnight(start, 0)
        while day < end and offset < 400:
            wd = str(petkit_weekday(day))
            for group in feed.get("schedule") or []:
                if not isinstance(group, dict):
                    continue
                days = {d.strip() for d in str(group.get("re", "")).split(",")}
                if wd not in days:
                    continue
                for meal in group.get("it") or []:
                    if not meal_enabled(meal):
                        continue
                    t = to_int(meal.get("t"), None)
                    if t is None:
                        continue
                    fire = day + t
                    if start <= fire < end:
                        found.append({
                            "fire": fire, "t": t,
                            "a1": to_float(meal.get("a1"), 0.0) or 0.0,
                            "a2": to_float(meal.get("a2"), 0.0) or 0.0,
                            "id": meal.get("id") or f"n_{t}", "kind": "meal"})
            offset += 1
            day = local_midnight(start, offset)
    for once in feed.get("deferred") or []:
        if not isinstance(once, dict):
            continue
        fire = to_float(once.get("fire_at"), None)
        if fire is not None and start <= fire < end:
            found.append({
                "fire": fire, "t": None,
                "a1": to_float(once.get("a1"), 0.0) or 0.0,
                "a2": to_float(once.get("a2"), 0.0) or 0.0,
                "id": once.get("id", ""), "kind": "once"})
    found.sort(key=lambda o: o["fire"])
    return found


def next_meal(feed: Any, now: float, horizon_days: int = 8) -> dict[str, Any] | None:
    """The first meal strictly after ``now`` within a week and a day."""
    upcoming = occurrences(feed, now + 1, local_midnight(now, horizon_days))
    return upcoming[0] if upcoming else None


def grams_per_portion(feed: Any) -> float:
    gpp = to_float((feed or {}).get("gramsPerPortion"), None) if isinstance(feed, dict) else None
    return gpp if gpp and gpp > 0 else float(codes.DEFAULT_GRAMS_PER_PORTION)


def amount_grams(device_type: str, feed: Any, a1: float, a2: float = 0.0) -> float:
    """A meal's size in grams: exact on a D3 (it schedules in grams), an
    ESTIMATE everywhere else, from the owner's "1 portion ≈ N g"."""
    if codes.feed_amount_unit(device_type) == "grams":
        return round(a1, 1)
    return round((a1 + a2) * grams_per_portion(feed), 1)


def describe_amount(device_type: str, feed: Any, a1: float, a2: float = 0.0) -> str:
    """``"20 g"`` on a D3, ``"3 portions (≈30 g)"`` on a portion feeder."""
    if codes.feed_amount_unit(device_type) == "grams":
        return f"{_num(a1)} g"
    total = a1 + a2
    word = "portion" if total == 1 else "portions"
    return f"{_num(total)} {word} (≈{_num(amount_grams(device_type, feed, a1, a2))} g)"


def _num(n: float) -> str:
    return str(int(n)) if float(n).is_integer() else f"{n:.1f}".rstrip("0").rstrip(".")


def clock(fire: float) -> str:
    return time.strftime("%H:%M", time.localtime(fire))


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat()


def device_name(device: Any) -> str:
    label = getattr(device, "label", "") or ""
    return label or f"{device.device_type.upper()} {device.petkit_id}"


# --- what the device actually did -------------------------------------------

def is_dispense(code: Any) -> bool:
    """A feeding event that means food left the hopper (or started to).

    Eating events share the kind and are not dispenses; a cancel is not one
    either.
    """
    return (code is not None and code.kind == codes.KIND_FEEDING
            and code.role != codes.ROLE_STOP
            and "eating" not in (code.label or "").lower())


def note_dispense(device: Any, now: float | None = None) -> None:
    """Record that the device reported a dispense, for `check_missed`.

    A dispense after a reported miss also clears it: whoever saw the alert and
    fed the cat by hand has answered it.
    """
    now = time.time() if now is None else now
    recent = [t for t in device.state.get("recentFeeds") or []
              if isinstance(t, (int, float)) and now - t < 2 * 86400]
    recent.append(round(now, 1))
    device.state["recentFeeds"] = recent[-RECENT_FEEDS_KEEP:]
    device.state["lastDispense"] = iso(now)
    if device.state.get("mealMissed"):
        device.state["mealMissed"] = False


def check_missed(device: Any, now: float | None = None) -> list[dict[str, Any]]:
    """Judge every meal whose grace period has run out since the last call.

    The first call for a device only sets the cursor: meals before the add-on
    (re)started are not judged, because the dispense reports from that time
    were never seen and every one would read as missed.

    Returns the meals newly found missed; ``device.state`` carries the result
    (``mealMissed``, ``lastMissedMeal``, ``lastMissedMealText``,
    ``lastMealOk``) for HA and the panel.
    """
    now = time.time() if now is None else now
    feed = device.config.get("feed_schedule")
    cursor = to_float(device.state.get("feedWatchCursor"), None)
    until = now - MISSED_GRACE
    if cursor is None:
        device.state["feedWatchCursor"] = until
        return []
    cursor = max(cursor, until - MAX_LOOKBACK)
    if until <= cursor:
        return []
    device.state["feedWatchCursor"] = until
    if not isinstance(feed, dict):
        return []

    recent = [t for t in device.state.get("recentFeeds") or []
              if isinstance(t, (int, float))]
    missed = []
    for meal in occurrences(feed, cursor, until):
        fed = any(meal["fire"] - EARLY_TOLERANCE <= t <= meal["fire"] + MISSED_GRACE
                  for t in recent)
        what = describe_amount(device.device_type, feed, meal["a1"], meal["a2"])
        if fed:
            device.state["lastMealOk"] = iso(meal["fire"])
            if device.state.get("mealMissed"):
                device.state["mealMissed"] = False
            log.info("Feeder %s: meal %s (%s) ran", device_name(device),
                     clock(meal["fire"]), what)
            continue
        missed.append(meal)
        device.state["mealMissed"] = True
        device.state["lastMissedMeal"] = iso(meal["fire"])
        device.state["lastMissedMealText"] = f"{clock(meal['fire'])} · {what}"
        log.warning(
            "Feeder %s: scheduled meal %s (%s) did NOT run - no dispense "
            "report within %d min. Last schedule fetch: %s",
            device_name(device), clock(meal["fire"]), what, MISSED_GRACE // 60,
            device.state.get("lastFeedFetchText") or "never since start")
    return missed


def plan_state(device: Any, now: float | None = None) -> dict[str, Any]:
    """The ``plan`` block of the HA state document, and of the panel's view."""
    now = time.time() if now is None else now
    feed = device.config.get("feed_schedule")
    nxt = next_meal(feed, now) if isinstance(feed, dict) else None
    state = device.state or {}
    out: dict[str, Any] = {
        "enabled": not is_paused(feed),
        "mealMissed": bool(state.get("mealMissed")),
        "lastMissedMeal": state.get("lastMissedMeal"),
        "lastMissedMealText": state.get("lastMissedMealText") or "",
        "lastMealOk": state.get("lastMealOk"),
        "lastFeedFetch": state.get("lastFeedFetch"),
        "nextMeal": None,
        "nextMealGrams": None,
        "nextMealText": "",
    }
    if nxt:
        out["nextMeal"] = iso(nxt["fire"])
        out["nextMealGrams"] = amount_grams(device.device_type, feed, nxt["a1"], nxt["a2"])
        out["nextMealText"] = (f"{clock(nxt['fire'])} · "
                               f"{describe_amount(device.device_type, feed, nxt['a1'], nxt['a2'])}")
    left = food_left(device)
    out["foodLeft"] = None if left is None else round(left)
    out["dailyGrams"] = daily_grams(device.device_type, feed)
    out["foodLastsUntil"] = None
    if left is not None and out["dailyGrams"]:
        out["foodLastsUntil"] = iso(now + left / out["dailyGrams"] * 86400)
    out["profile"] = active_profile(device)
    out["profiles"] = sorted(profiles(device))
    return out


# --- what is left in the hopper ----------------------------------------------
#
# No feeder reports how much food is in its hopper -- `food` is a low/not-low
# flag at best. So the owner says how much they put in (the `Food Remaining`
# number), and every dispense is subtracted. It is a running ESTIMATE, honest
# only as long as each dispense's amount is known; on a feeder without a scale
# it rests on the owner's grams-per-portion.

def food_left(device: Any) -> float | None:
    value = (device.config.get("local") or {}).get("foodLeft")
    return to_float(value, None)


def set_food_left(device: Any, grams: float, now: float | None = None) -> None:
    local = device.config.setdefault("local", {})
    local["foodLeft"] = max(0.0, round(float(grams), 1))
    local["foodLeftAt"] = time.time() if now is None else now


def daily_grams(device_type: str, feed: Any) -> float:
    """Grams the plan dispenses on an average day (all seven weekdays)."""
    if not isinstance(feed, dict) or is_paused(feed):
        return 0.0
    total = 0.0
    for group in feed.get("schedule") or []:
        if not isinstance(group, dict):
            continue
        days = {to_int(d, 0) for d in str(group.get("re", "")).split(",")} & set(range(1, 8))
        for meal in group.get("it") or []:
            if meal_enabled(meal):
                total += len(days) * amount_grams(
                    device_type, feed, to_float(meal.get("a1"), 0) or 0,
                    to_float(meal.get("a2"), 0) or 0)
    return round(total / 7, 1)


#: Content keys a feed-done report carries the dispensed amount in.
_REAL_AMOUNT_KEYS = ("real_amount", "real_amount1", "real_amount2",
                     "realAmount", "realAmount1", "realAmount2")


def dispensed_grams(device: Any, content: dict | None, now: float) -> float | None:
    """How many grams one finished feed took out of the hopper.

    The device's own figure first, read in the model's wire unit (grams on a
    D3, tenths of a portion on a D4/D4H, portions per hopper on a D4SH). Without
    one, the scheduled meal it belongs to, then the last manual feed we sent.
    None when nothing tells -- better to leave the estimate alone than to guess.
    """
    feed = device.config.get("feed_schedule")
    content = content or {}
    raw = [to_float(content.get(k), None) for k in _REAL_AMOUNT_KEYS if k in content]
    raw = [r for r in raw if r is not None]
    if raw:
        amount = sum(raw)
        enc = codes.FEED_SCHEDULE_AMOUNT_ENCODING.get(device.device_type.lower())
        if enc and enc[2] == "grams":
            return amount
        if enc:
            amount = amount / enc[1]
        return round(amount * grams_per_portion(feed), 1)
    for meal in occurrences(feed, now - MISSED_GRACE, now + EARLY_TOLERANCE):
        return amount_grams(device.device_type, feed, meal["a1"], meal["a2"])
    manual = (device.config.get("local") or {}).get("lastManualFeed") or {}
    if isinstance(manual, dict) and now - (to_float(manual.get("at"), 0) or 0) < 600:
        return to_float(manual.get("grams"), None)
    return None


def consume(device: Any, content: dict | None, now: float | None = None) -> float | None:
    """Subtract one finished feed from the hopper estimate; returns grams."""
    now = time.time() if now is None else now
    left = food_left(device)
    if left is None:
        return None
    grams = dispensed_grams(device, content, now)
    if grams:
        device.config.setdefault("local", {})["foodLeft"] = max(0.0, round(left - grams, 1))
    return grams


# --- named plans ----------------------------------------------------------------
#
# A profile is a saved copy of the meal groups ("Normal", "Diet", "Holiday"),
# applied by replacing the live schedule's groups with it. Stored next to the
# schedule, in `config["feed_profiles"]`, never served to the device.

PROFILE_NAME_MAX = 40
PROFILES_MAX = 10


def profiles(device: Any) -> dict[str, Any]:
    value = device.config.get("feed_profiles")
    return value if isinstance(value, dict) else {}


def active_profile(device: Any) -> str:
    feed = device.config.get("feed_schedule")
    name = feed.get("profile") if isinstance(feed, dict) else ""
    if not name or name not in profiles(device):
        return ""
    # Still the profile only while the meals are unchanged since applying it.
    return name if _groups_key(feed) == _groups_key(profiles(device)[name]) else ""


def _groups_key(feed: Any) -> str:
    groups = feed.get("schedule") if isinstance(feed, dict) else None
    return json.dumps([{"re": g.get("re"), "it": [
        {k: m.get(k) for k in ("t", "a1", "a2", "off")} for m in g.get("it") or []]}
        for g in groups or [] if isinstance(g, dict)], sort_keys=True)


def clean_profile_name(name: Any) -> str:
    return " ".join(str(name or "").split())[:PROFILE_NAME_MAX]


def describe_schedule(device_type: str, feed: Any) -> str:
    """One log line's worth of a schedule: ``07:00 3 portions, 12:00 …``."""
    if not isinstance(feed, dict):
        return "no schedule"
    if is_paused(feed):
        return "PAUSED"
    parts = []
    for group in feed.get("schedule") or []:
        if not isinstance(group, dict):
            continue
        meals = [m for m in group.get("it") or [] if meal_enabled(m)]
        if not meals:
            continue
        days = _days_text(group.get("re", ""))
        txt = ", ".join(
            f"{clock_of(to_int(m.get('t'), 0))} "
            f"{describe_amount(device_type, feed, to_float(m.get('a1'), 0) or 0, to_float(m.get('a2'), 0) or 0)}"
            for m in sorted(meals, key=lambda m: to_int(m.get("t"), 0)))
        parts.append(f"[{days}] {txt}")
    return "; ".join(parts) or "no meals"


def clock_of(seconds: int) -> str:
    return f"{seconds // 3600:02d}:{seconds // 60 % 60:02d}"


_DAY_NAMES = {1: "Sun", 2: "Mon", 3: "Tue", 4: "Wed", 5: "Thu", 6: "Fri", 7: "Sat"}


def _days_text(re_value: Any) -> str:
    days = sorted({to_int(d, 0) for d in str(re_value).split(",")} & set(_DAY_NAMES))
    if len(days) == 7:
        return "daily"
    return ",".join(_DAY_NAMES[d] for d in days)


# --- the watcher --------------------------------------------------------------

#: How often the watcher wakes. A minute keeps "Next Meal" current and reports a
#: miss at most a minute after its grace period ends.
WATCH_INTERVAL = 60.0


async def watch_loop(registry: Any, publisher: Any = None, hub: Any = None,
                     interval: float = WATCH_INTERVAL) -> None:
    """Forever: judge due meals, and re-publish a feeder's plan when it moved.

    ``publisher`` and ``hub`` are optional and duck-typed (``publish_state``,
    ``publish``) so this runs with ``--no-ha`` too -- the warning in the log is
    the point even without Home Assistant.
    """
    last: dict[int, dict] = {}
    while True:
        try:
            await watch_once(registry, publisher, hub, last)
        except Exception:  # noqa: BLE001 - a watcher that dies watches nothing
            log.exception("Feed watcher iteration failed")
        await asyncio.sleep(interval)


async def watch_once(registry: Any, publisher: Any, hub: Any,
                     last: dict[int, dict], now: float | None = None) -> None:
    now = time.time() if now is None else now
    for device in registry.all():
        # Last Seen is in every device's state document, but nothing else
        # republishes a device that only heartbeats -- so it is refreshed here,
        # in five-minute steps rather than on every poll.
        seen = int(max(device.last_heartbeat, device.last_state_report,
                       device.last_seen, device.last_mqtt) // 300)
        snapshot: dict[str, Any] = {"seen": seen}
        missed: list[dict[str, Any]] = []
        if device.is_feeder:
            missed = check_missed(device, now)
            if hub is not None:
                for meal in missed:
                    hub.publish("feed", device.petkit_id,
                                f"missed meal {clock(meal['fire'])} - no dispense reported")
            snapshot["plan"] = plan_state(device, now)
            if device.device_type.lower() in codes.FEED_SCHEDULE_ESP32_SHAPE:
                # These feeders count meals on a UTC clock, so their served
                # times move with DST: have them re-fetch when the offset does.
                snapshot["utcoff"] = time.localtime(now).tm_gmtoff
        previous = last.get(device.petkit_id)
        if (previous is not None and "utcoff" in snapshot
                and previous.get("utcoff") not in (None, snapshot["utcoff"])
                and isinstance(device.config.get("feed_schedule"), dict)):
            log.info("Feeder %s: UTC offset changed, asking it to re-fetch its "
                     "schedule", device_name(device))
            device.command_queue.append({"msgType": 1, "payload": {"feed_get": "1"},
                                         "timestamp": int(now)})
        if previous is not None and (previous.get("plan") or {}).get("foodLeft") != (
                snapshot.get("plan") or {}).get("foodLeft"):
            # The hopper estimate lives in `config`, which only a save persists.
            mark = getattr(registry, "mark_dirty", None)
            if mark is not None:
                mark()
        if missed or snapshot != previous:
            last[device.petkit_id] = snapshot
            if publisher is not None:
                await publisher.publish_state(device)
