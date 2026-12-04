"""Litter box visits: the one list every count of them is taken from.

A visit is a Timeline visit card -- `group_sessions` over the stored rows --
and nothing else. The litter box page, the Pets page, the health signs and the
pet's Home Assistant sensors all read `litter_visits`, so "Klo heute" cannot
say 3 on one page and 4 on another. Before this they had three sources: the
Timeline's cards, the visit-summary reports alone (which miss a visit that
never sent one and ignore the pet a step carried), and every toilet-kind row
(which counts a visit once per report that named the cat).

`at` is when the cat went IN (the card's `display_ts`), which is what "today"
and "last visit" mean to an owner; the report that closes a visit arrives
after she has left.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from petkit_local.events.litter_analysis import LitterAnalysis, of_session
from petkit_local.events.sessions import group_sessions
from petkit_local.utils.timeutil import local_day_start

#: Below this a reading is the scale before the cat settled, not a cat (a
#: 120 g "visit" is a paw). Such a visit still counts, just not as a weighing.
MIN_WEIGHT_G = 500

#: Rows are selected by ARRIVAL time but visits are dated by ENTRY time, which
#: is earlier. A visit whose closing report came this long after the window
#: started is still read, then filtered on `at`.
_ARRIVAL_SLACK = 3600.0


@dataclass(frozen=True)
class LitterVisit:
    device_id: int | None
    pet_id: int | None
    at: float
    weight: float | None  # grams, None when unweighed or below MIN_WEIGHT_G
    duration: float | None  # seconds
    #: What the box saw in the litter afterwards (T5 with Urine pH Detection
    #: on); None for a visit no analysis was reported for.
    analysis: LitterAnalysis | None = None


def from_sessions(sessions: list[dict[str, Any]]) -> list[LitterVisit]:
    """The visit cards among `group_sessions` output, oldest first."""
    out = []
    for s in sessions:
        if s.get("kind") != "visit":
            continue
        weight = s.get("weight")
        out.append(LitterVisit(
            device_id=s.get("device_id"),
            pet_id=s.get("pet_id"),
            at=float(s.get("display_ts") or s.get("ts") or 0),
            weight=float(weight) if weight and weight >= MIN_WEIGHT_G else None,
            duration=s.get("duration_sec"),
            analysis=of_session(s),
        ))
    out.sort(key=lambda v: v.at)
    return out


async def litter_visits(store: Any, since: float, until: float | None = None,
                        device_id: int | None = None) -> list[LitterVisit]:
    """Every visit that BEGAN in `[since, until)`, every pet and nobody."""
    if store is None:
        return []
    rows = await store.visit_episode_rows(since - _ARRIVAL_SLACK, until, device_id)
    return [v for v in from_sessions(group_sessions(rows))
            if v.at >= since and (until is None or v.at < until)]


def pet_summary(visits: list[LitterVisit], pet_id: int, now: float) -> dict[str, Any]:
    """What a pet's own HA sensors show, from `visits` (any order).

    `{last_visit_ts, visits_today, last_visit_weight, last_visit_duration,
    last_device_id}`. "Today" starts at LOCAL midnight; the last weight is
    the last visit's own, so a visit the scale missed reads unknown rather
    than repeating an older one as if it were new. Whole grams and whole
    seconds: the scale reports integers, and the sub-second part of a
    duration is transport latency.
    """
    mine = [v for v in visits if v.pet_id == pet_id]
    day_start = local_day_start(now)
    latest = max(mine, key=lambda v: v.at) if mine else None
    return {
        "last_visit_ts": latest.at if latest else None,
        "visits_today": sum(1 for v in mine if day_start <= v.at <= now),
        "last_visit_weight": round(latest.weight) if latest and latest.weight else None,
        "last_visit_duration": round(latest.duration)
        if latest and latest.duration is not None else None,
        "last_device_id": latest.device_id if latest else None,
    }
