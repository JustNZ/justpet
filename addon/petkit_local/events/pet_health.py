"""Is a cat behaving like herself? Health signs from her own litter visits.

Every rule compares a cat with her OWN recent past, never with a fixed weight or
count: a household adds a kitten or a 7 kg tom without configuring anything,
and "normal" is whatever that animal has been doing. Pure functions over a list
of visits, so the panel, Home Assistant and the tests all read one answer.

The three signs are the ones a vet asks about first:

* **weight_loss** -- the last week's typical weight is 5 % or more below the
  three weeks before it. Medians, not means: one visit with two paws on the
  scale (1.74 kg for a 4 kg cat, seen live) must not move either side.
* **no_visit** -- nothing for 24 hours from a cat who normally goes daily.
* **frequent_visits** -- far more visits in the last 24 hours than her usual
  day; frequent small visits are the classic early sign of a urinary problem.

Each needs enough history to have a "usual" at all, and says nothing until it
has it: a new cat, or a fresh install, raises no alarms for her first days.
"""
from __future__ import annotations

import math
import statistics
from dataclasses import dataclass, field
from typing import Any

from petkit_local.events.visits import MIN_WEIGHT_G, LitterVisit, litter_visits

DAY = 86400.0

#: weight_loss: recent window, baseline window, and how much lower is "loss".
RECENT_DAYS = 7
BASELINE_DAYS = 28  # the baseline is days 8..28 ago
WEIGHT_DROP = 0.05
MIN_RECENT_WEIGHINGS = 3
MIN_BASELINE_WEIGHINGS = 5

#: Visit-frequency rules: the baseline is the 14 days before the last 24 h.
FREQ_BASELINE_DAYS = 14
MIN_HISTORY_DAYS = 3
#: no_visit fires only for a cat whose usual is at least this many a day.
DAILY_VISITOR = 1.0
#: frequent_visits: at least double her usual day AND at least this many more.
FREQ_FACTOR = 2.0
FREQ_MARGIN = 3

ALERTS = ("weight_loss", "no_visit", "frequent_visits")


@dataclass
class Visit:
    at: float
    weight: float | None = None


@dataclass
class Health:
    """What one cat's visits say. Weights in grams, rates per day."""

    visits_24h: int = 0
    visits_per_day: float | None = None  # her usual, over the baseline window
    weight_7d: int | None = None  # median of the last week
    weight_baseline: int | None = None  # median of days 8..28 ago
    weight_change_pct: float | None = None
    last_visit: float | None = None
    alerts: dict[str, bool] = field(default_factory=lambda: dict.fromkeys(ALERTS, False))

    def as_dict(self) -> dict[str, Any]:
        return {
            "visits_24h": self.visits_24h,
            "visits_per_day": self.visits_per_day,
            "weight_7d": self.weight_7d,
            "weight_baseline": self.weight_baseline,
            "weight_change_pct": self.weight_change_pct,
            "last_visit": self.last_visit,
            "alerts": dict(self.alerts),
        }


def _median(values: list[float]) -> int | None:
    return round(statistics.median(values)) if values else None


def assess(visits: list[Visit], now: float, unrecognised_24h: int = 0) -> Health:
    """Evaluate one cat. `visits` may be in any order and span any length.

    `unrecognised_24h` is how many visits in the last 24 hours nobody was
    recognised on, on the boxes she uses. Any of them could have been her, so
    `no_visit` stays quiet while there are some: it is a warning that she has
    not been, and an anonymous visit means we cannot say that.
    """
    h = Health()
    if not visits:
        return h
    h.last_visit = max(v.at for v in visits)
    first = min(v.at for v in visits)

    def weights(start: float, end: float) -> list[float]:
        return [v.weight for v in visits
                if start <= v.at < end and v.weight is not None and v.weight >= MIN_WEIGHT_G]

    recent = weights(now - RECENT_DAYS * DAY, now + 1)
    base = weights(now - BASELINE_DAYS * DAY, now - RECENT_DAYS * DAY)
    h.weight_7d = _median(recent)
    h.weight_baseline = _median(base)
    if (len(recent) >= MIN_RECENT_WEIGHINGS and len(base) >= MIN_BASELINE_WEIGHINGS
            and h.weight_baseline):
        h.weight_change_pct = round((h.weight_7d - h.weight_baseline) / h.weight_baseline * 100, 1)
        h.alerts["weight_loss"] = h.weight_7d <= h.weight_baseline * (1 - WEIGHT_DROP)

    h.visits_24h = sum(1 for v in visits if v.at >= now - DAY)
    # The usual day: the baseline window, but never reaching back before the
    # first visit we have -- a week-old install is a week of history, and
    # dividing by 14 would halve her normal and make every day look busy.
    # Counted in whole days, since visits cluster within a day: a first visit
    # at 22:00 three days ago is three-and-a-bit days of history, not three.
    window_start = max(now - DAY - FREQ_BASELINE_DAYS * DAY, first)
    window_days = math.ceil((now - DAY - window_start) / DAY - 1e-9)
    if window_days >= MIN_HISTORY_DAYS:
        n = sum(1 for v in visits if window_start <= v.at < now - DAY)
        h.visits_per_day = round(n / window_days, 1)
        usual = n / window_days
        h.alerts["no_visit"] = (usual >= DAILY_VISITOR and h.last_visit < now - DAY
                                and not unrecognised_24h)
        h.alerts["frequent_visits"] = (usual > 0 and h.visits_24h >= usual * FREQ_FACTOR
                                       and h.visits_24h >= usual + FREQ_MARGIN)
    return h


def assess_household(visits: list[LitterVisit], pet_ids: list[int],
                     now: float) -> dict[int, Health]:
    """`assess` for each pet in `pet_ids`, from one list of `visits`."""
    out: dict[int, Health] = {}
    for pid in pet_ids:
        mine = [v for v in visits if v.pet_id == pid]
        boxes = {v.device_id for v in mine}
        unknown = sum(1 for v in visits if v.pet_id is None and v.device_id in boxes
                      and v.at >= now - DAY)
        out[pid] = assess([Visit(v.at, v.weight) for v in mine], now, unknown)
    return out


async def household(store: Any, pet_ids: list[int], now: float) -> dict[int, Health]:
    """`assess_household` over the visits of the last `BASELINE_DAYS`."""
    return assess_household(await litter_visits(store, now - BASELINE_DAYS * DAY),
                            pet_ids, now)
