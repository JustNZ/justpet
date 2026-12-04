"""Each pet's day at a glance: litter box, feeder and health signs together.

`GET /api/pets/overview` backs the Pets page cards and the health notes on
Home. Litter visits come from every box (attribution is per visit, so a cat
using two boxes is summed for free); meals come from the feeders the pet is
assigned to.

Which feeder is whose is the owner's choice (`pets.feeder_ids_json`), because
nothing in a feeder's data names the animal eating from it. Until the owner
chooses, a feeder whose name contains the pet's name is taken -- households
name feeders after cats ("Futterautomat Yuki") far more often than not -- and
the answer says it guessed, so the panel can show it as a suggestion.
"""
from __future__ import annotations

import json
import re
import statistics
import time
from typing import Any

from aiohttp import web

from petkit_local.devices import feed_plan
from petkit_local.events import pet_health
from petkit_local.events.visits import litter_visits
from petkit_local.utils.coerce import to_int
from petkit_local.web.api._common import _pets_by_id
from petkit_local.web.api.feed_stats import device_feeds


def _ids(value: Any) -> list[int] | None:
    """A stored JSON id list; None when never set (or unreadable)."""
    if value is None:
        return None
    try:
        parsed = json.loads(value) if isinstance(value, str) else value
        return [int(x) for x in parsed]
    except (TypeError, ValueError):
        return None


def guess_feeders(pet_name: str, feeders: list[Any]) -> list[int]:
    """Feeders whose name contains the pet's name as a whole word."""
    name = (pet_name or "").strip()
    if not name:
        return []
    pattern = re.compile(rf"(?<!\w){re.escape(name)}(?!\w)", re.IGNORECASE)
    return [d.petkit_id for d in feeders if pattern.search(feed_plan.device_name(d))]


async def api_pets_overview(request: web.Request) -> web.Response:
    """`{pets: [...], feeders: [{id, name}]}`, one entry per pet."""
    store = request.app.get("event_store")
    registry = request.app["registry"]
    pets = list((await _pets_by_id(request)).values())
    feeders = [d for d in registry.all() if d.is_feeder]
    now = time.time()
    today = feed_plan.local_midnight(now, 0)

    # The same visits the litter box page and HA count (events/visits.py).
    visits = await litter_visits(store, now - pet_health.BASELINE_DAYS * pet_health.DAY)
    health = pet_health.assess_household(visits, [p["id"] for p in pets], now)
    feeds_today: dict[int, list[dict[str, Any]]] = {}
    for d in feeders:
        feeds_today[d.petkit_id] = await device_feeds(d, store, today)

    out = []
    for pet in pets:
        pid = pet["id"]
        chosen = _ids(pet.get("feeder_ids_json"))
        auto = chosen is None
        feeder_ids = guess_feeders(pet.get("name", ""), feeders) if auto else chosen
        meals = [f for fid in feeder_ids for f in feeds_today.get(fid, [])]
        mine = [v for v in visits if v.pet_id == pid]
        weighed = [v for v in mine if v.weight is not None]
        latest = max(weighed, key=lambda v: v.at) if weighed else None
        faces = pet.get("faces") or []
        h = health.get(pid) or pet_health.Health()
        out.append({
            "id": pid,
            "name": pet.get("name"),
            "photo_url": faces[0]["url"] if faces else None,
            "feeder_ids": feeder_ids,
            "feeders_auto": auto,
            "today": {
                "visits": sum(1 for v in mine if v.at >= today),
                "meals": len(meals),
                "grams": round(sum(f["grams"] or 0 for f in meals), 1),
                "grams_estimated": any(f["estimated"] for f in meals),
            },
            "latest_weight": round(latest.weight) if latest else None,
            "health": h.as_dict(),
        })
    return web.json_response({
        "pets": out,
        "feeders": [{"id": d.petkit_id, "name": feed_plan.device_name(d)} for d in feeders],
    })


#: The longest history one request may ask for: the event retention floor
#: (`retention.EVENTS_MIN_DAYS`) guarantees this much exists.
HISTORY_MAX_DAYS = 90


async def api_pet_history(request: web.Request) -> web.Response:
    """GET ``/api/pets/{id}/history?days=30``: one pet's days, oldest first.

    ``{days: [{date, visits, weight, soft_stools, hard_stools, urine_clumps,
    analysed, meals, grams}], feeder_ids}`` -- every litter box and every
    feeder she is assigned to, cut at LOCAL midnight like every other day in
    this add-on. ``weight`` is the day's median weighing in grams (one visit
    with two paws on the scale must not move it, `events/pet_health.py`);
    ``analysed`` counts the visits the box analysed, so a day with none reads
    "unknown" for stool rather than "firm". Backs the app's pet profile.
    """
    store = request.app.get("event_store")
    registry = request.app["registry"]
    pid = to_int(request.match_info.get("id"), None)
    pets = await _pets_by_id(request)
    pet = pets.get(pid) if pid is not None else None
    if pet is None:
        return web.json_response({"error": "not found"}, status=404)
    days = max(1, min(HISTORY_MAX_DAYS, to_int(request.query.get("days"), 30) or 30))
    now = time.time()
    bounds = [(feed_plan.local_midnight(now, -offset), feed_plan.local_midnight(now, -offset + 1))
              for offset in range(days - 1, -1, -1)]

    visits = [v for v in await litter_visits(store, bounds[0][0], bounds[-1][1])
              if v.pet_id == pid]

    feeders = [d for d in registry.all() if d.is_feeder]
    chosen = _ids(pet.get("feeder_ids_json"))
    feeder_ids = guess_feeders(pet.get("name", ""), feeders) if chosen is None else chosen
    feeds: list[dict[str, Any]] = []
    for d in feeders:
        if d.petkit_id in feeder_ids:
            feeds += await device_feeds(d, store, bounds[0][0])

    out = []
    for start, end in bounds:
        day = [v for v in visits if start <= v.at < end]
        weights = [v.weight for v in day if v.weight is not None]
        analysed = [v.analysis for v in day if v.analysis is not None]
        meals = [f for f in feeds if start <= f["ts"] < end]
        out.append({
            "date": time.strftime("%Y-%m-%d", time.localtime(start + 43200)),
            "visits": len(day),
            "weight": round(statistics.median(weights)) if weights else None,
            "analysed": len(analysed),
            "soft_stools": sum(a.soft_stools for a in analysed),
            "hard_stools": sum(a.hard_stools for a in analysed),
            "urine_clumps": sum(a.urine_clumps for a in analysed),
            "meals": len(meals),
            "grams": round(sum(f["grams"] or 0 for f in meals), 1),
        })
    return web.json_response({"days": out, "feeder_ids": feeder_ids})
