"""A feeder's dispense history: per-day totals for the panel's chart, and every
single feed as CSV.

Built from the stored events, so it reaches back as far as event retention
does. One row per FINISHED feed (a `done` feeding event); starts and eating
events are not dispenses and would count every meal twice.

Grams follow `feed_plan.dispensed_grams`: the device's own amount when the
report carries one (exact on a D3), otherwise the scheduled meal at that time
-- an estimate, flagged as such in the CSV.
"""
from __future__ import annotations

import csv
import io
import json
import time
from typing import Any

from aiohttp import web

from petkit_local.devices import feed_plan
from petkit_local.events import codes
from petkit_local.utils.coerce import to_int
from petkit_local.web.api._common import _device_or_404

MAX_DAYS = 365


def _content(row: dict[str, Any]) -> dict[str, Any]:
    try:
        value = json.loads(row.get("content_json") or "{}")
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


async def _feeds(request: web.Request, days: int) -> tuple[Any, list[dict[str, Any]]]:
    d = _device_or_404(request)
    if not d.is_feeder:
        raise web.HTTPBadRequest(text=json.dumps({"error": "not a feeder"}),
                                 content_type="application/json")
    start = feed_plan.local_midnight(time.time(), -(days - 1))
    return d, await device_feeds(d, request.app.get("event_store"), start)


async def device_feeds(d: Any, store: Any, start: float) -> list[dict[str, Any]]:
    """Every finished feed of one feeder since `start`, oldest first:
    `[{ts, manual, grams, estimated}]`."""
    rows = await store.query_timeline(device_id=d.petkit_id, start_ts=start,
                                      event_kind=codes.KIND_FEEDING,
                                      limit=20000) if store is not None else []
    feeds = []
    for row in rows:
        code = codes.lookup(row.get("event_type"), d.device_type)
        if code is None or code.role != codes.ROLE_DONE or code.done_word != "feeding":
            continue
        content = _content(row)
        ts = float(row.get("ts") or 0)
        has_real = any(k in content for k in feed_plan._REAL_AMOUNT_KEYS)
        grams = feed_plan.dispensed_grams(d, content, ts) if has_real else None
        if grams is None:
            meals = feed_plan.occurrences(d.config.get("feed_schedule"),
                                          ts - feed_plan.MISSED_GRACE,
                                          ts + feed_plan.EARLY_TOLERANCE)
            if meals:
                grams = feed_plan.amount_grams(d.device_type, d.config.get("feed_schedule"),
                                               meals[0]["a1"], meals[0]["a2"])
        feeds.append({
            "ts": ts,
            "manual": bool(to_int(content.get("manual"), 0)),
            "grams": grams,
            "estimated": not has_real or codes.feed_amount_unit(d.device_type) != "grams",
        })
    feeds.sort(key=lambda f: f["ts"])
    return feeds


def _days_param(request: web.Request) -> int:
    return max(1, min(MAX_DAYS, to_int(request.query.get("days"), 30) or 30))


async def api_feed_stats(request: web.Request) -> web.Response:
    """GET ``?days=30``: ``{days: [{date, feeds, manual, grams}], planned, estimated,
    today: [{ts, manual, grams}]}``."""
    days = _days_param(request)
    d, feeds = await _feeds(request, days)
    now = time.time()
    out = []
    for offset in range(days - 1, -1, -1):
        start = feed_plan.local_midnight(now, -offset)
        end = feed_plan.local_midnight(now, -offset + 1)
        day = [f for f in feeds if start <= f["ts"] < end]
        out.append({
            "date": time.strftime("%Y-%m-%d", time.localtime(start + 43200)),
            "feeds": len(day),
            "manual": sum(1 for f in day if f["manual"]),
            "grams": round(sum(f["grams"] or 0 for f in day), 1),
        })
    today_start = feed_plan.local_midnight(now, 0)
    return web.json_response({
        "days": out,
        "planned": feed_plan.daily_grams(d.device_type, d.config.get("feed_schedule")),
        "estimated": codes.feed_amount_unit(d.device_type) != "grams",
        # Today's finished dispenses, so a client can lay them against the
        # plan: the timeline's feeding filter also holds "eating started" and
        # cannot tell a dispense from a meal being eaten.
        "today": [{"ts": f["ts"], "manual": f["manual"], "grams": f["grams"]}
                  for f in feeds if f["ts"] >= today_start],
    })


async def api_feed_history_csv(request: web.Request) -> web.Response:
    """GET ``?days=90``: every finished feed as CSV, local time."""
    days = _days_param(request)
    d, feeds = await _feeds(request, days)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["date", "time", "kind", "grams", "grams_estimated"])
    for f in feeds:
        lt = time.localtime(f["ts"])
        writer.writerow([time.strftime("%Y-%m-%d", lt), time.strftime("%H:%M:%S", lt),
                         "manual" if f["manual"] else "scheduled",
                         "" if f["grams"] is None else f["grams"],
                         "yes" if f["estimated"] else "no"])
    name = "".join(c if c.isalnum() else "-" for c in feed_plan.device_name(d)).strip("-")
    return web.Response(
        text=buf.getvalue(), content_type="text/csv",
        headers={"Content-Disposition":
                 f'attachment; filename="feeding-{name or d.petkit_id}.csv"'})
