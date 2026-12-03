"""A litter box's visits per pet: how often each cat went, how long, how heavy.

Built from the same grouped sessions the Timeline shows (`events/sessions.py`),
so a visit here is exactly a visit card there: `toiletEvent` episodes only,
never a bare pet-appeared episode. Days are cut at LOCAL midnight, the end of a
day re-localized (`feed_plan.local_midnight`), so a DST day is 23 or 25 hours.

Weights are in grams, as the device reports them. A visit with no weight (the
scale had not settled) still counts as a visit but not towards any average.
"""
from __future__ import annotations

import json
import time
from typing import Any

from aiohttp import web

from petkit_local.devices import feed_plan
from petkit_local.events import ingest
from petkit_local.utils.coerce import to_int
from petkit_local.web.api._common import _device_or_404, _pet_fields, _pets_by_id

MAX_DAYS = 90
#: A reading below this is the scale before the cat settled, not a cat.
MIN_WEIGHT_G = 500


def _mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _pet_stats(visits: list[dict[str, Any]], bounds: list[tuple[float, float]],
               today_start: float) -> dict[str, Any]:
    per_day: list[dict[str, Any]] = []
    for start, end in bounds:
        day = [v for v in visits if start <= v["at"] < end]
        weights = [v["weight"] for v in day if v["weight"] is not None]
        per_day.append({
            "date": time.strftime("%Y-%m-%d", time.localtime(start + 43200)),
            "visits": len(day),
            "weight": round(_mean(weights)) if weights else None,
        })
    weighed = [v for v in visits if v["weight"] is not None]
    durations = [v["duration"] for v in visits if v["duration"]]
    latest = max(visits, key=lambda v: v["at"]) if visits else None
    latest_weight = max(weighed, key=lambda v: v["at"])["weight"] if weighed else None
    # The trend compares the first and the last day that HAVE a weight, rather
    # than the window's ends, which are empty whenever the cat skipped a day.
    weighed_days = [d["weight"] for d in per_day if d["weight"] is not None]
    change = (weighed_days[-1] - weighed_days[0]) if len(weighed_days) >= 2 else None
    return {
        "visits": len(visits),
        "visits_today": sum(1 for v in visits if v["at"] >= today_start),
        "avg_per_day": round(len(visits) / len(bounds), 1),
        "avg_duration_sec": round(_mean(durations)) if durations else None,
        "latest_weight": round(latest_weight) if latest_weight is not None else None,
        "avg_weight": round(_mean([v["weight"] for v in weighed])) if weighed else None,
        "weight_change": round(change) if change is not None else None,
        "last_visit": latest["at"] if latest else None,
        "days": per_day,
    }


async def api_litter_stats(request: web.Request) -> web.Response:
    """GET ``?days=7``: ``{days, pets: [{pet_id, pet_name, pet_photo_url, ...}]}``.

    One entry per pet that used the box in the window, most visits first; the
    visits nobody was recognised on are one more entry with ``pet_id: null``.
    """
    d = _device_or_404(request)
    if not d.is_litter:
        raise web.HTTPBadRequest(text=json.dumps({"error": "not a litter box"}),
                                 content_type="application/json")
    days = max(1, min(MAX_DAYS, to_int(request.query.get("days"), 7) or 7))
    now = time.time()
    bounds = [(feed_plan.local_midnight(now, -offset), feed_plan.local_midnight(now, -offset + 1))
              for offset in range(days - 1, -1, -1)]
    store = request.app.get("event_store")
    rows = await store.query_timeline(device_id=d.petkit_id, start_ts=bounds[0][0],
                                      end_ts=bounds[-1][1], limit=20000) if store else []
    by_pet: dict[Any, list[dict[str, Any]]] = {}
    for s in ingest.group_sessions(rows):
        if s.get("kind") != "visit":
            continue
        weight = s.get("weight")
        by_pet.setdefault(s.get("pet_id"), []).append({
            "at": float(s.get("display_ts") or s.get("ts") or 0),
            "weight": float(weight) if weight and weight >= MIN_WEIGHT_G else None,
            "duration": s.get("duration_sec"),
        })
    pets = await _pets_by_id(request)
    out = []
    for pet_id, visits in by_pet.items():
        out.append({"pet_id": pet_id, **_pet_fields(pets, pet_id),
                    **_pet_stats(visits, bounds, bounds[-1][0])})
    # Named pets first, by visits; the unrecognised bucket last.
    out.sort(key=lambda p: (p["pet_id"] is None, -p["visits"]))
    return web.json_response({"days": days, "pets": out})
