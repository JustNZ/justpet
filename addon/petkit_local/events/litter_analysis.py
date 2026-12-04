"""What a T5 saw in the litter after a visit: urine clumps, stools, urine pH.

The box analyses the waste itself and appends the result to the `clean_over`
that closes the visit's cleaning -- the fields `ph`, `urine_bolus`,
`soft_stools`, `hard_stools` and `detection_info`, read from the format string
in T5 `/app/bin/ctrl` (`,"ph":%.1f,"urine_bolus":%d,"soft_stools":%d,
"hard_stools":%d,"detection_info":%s`) and first captured live on 2026-12-04.
They are appended only while Urine pH Detection (`settings.phDetection`) is
on; the image side runs in `/app/bin/media` (`litter callback peeRes,
orangeRes, blueRes, cpRes, spRes`).

What is and is not established:

* **Counts** (`urine_bolus`, `soft_stools`, `hard_stools`) are integers that
  vary visit to visit and match what the visit left -- graded inferred.
* **pH** is read from the litter's COLOUR: orange/blue are PetKit's indicator
  litter. On the capture's clay litter every reading -- per visit and per
  waste photo in `detection_info` -- was exactly 7.0, which looks like a
  neutral default rather than a measurement. It is kept (`ph`) but every
  consumer must treat it as meaningful only on indicator litter.
* `ph_reason` 0 accompanied every analysed report; 4 and 5 appeared while the
  feature was off (`events/decode.py`). So anything but 0 means "not
  measured", and the pH is dropped for it.

The analysis belongs to the VISIT, not to the cleaning that carried it: a
`clean_over`'s `relate_event` names the visit's episode, so it is among the
visit card's steps (`events/sessions.py`) and is read from there.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from petkit_local.utils.coerce import to_float, to_int

#: The keys whose presence marks an analysed report.
ANALYSIS_KEYS = ("urine_bolus", "soft_stools", "hard_stools", "ph")


@dataclass(frozen=True)
class LitterAnalysis:
    urine_clumps: int
    soft_stools: int
    hard_stools: int
    #: The box's urine pH reading; meaningful only on pH indicator litter.
    ph: float | None
    #: One reading per waste photo (`detection_info[].ph`).
    ph_readings: tuple[float, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {
            "urine_clumps": self.urine_clumps,
            "soft_stools": self.soft_stools,
            "hard_stools": self.hard_stools,
            "ph": self.ph,
            "ph_readings": list(self.ph_readings),
        }


def from_content(content: Any) -> LitterAnalysis | None:
    """The analysis one report carries, or None if it carries none.

    Never raises: device input, so every field degrades to 0/None.
    """
    if not isinstance(content, dict) or not any(k in content for k in ANALYSIS_KEYS):
        return None
    measured = to_int(content.get("ph_reason"), 0) == 0
    readings: list[float] = []
    info = content.get("detection_info")
    if isinstance(info, list):
        for item in info:
            ph = to_float(item.get("ph"), None) if isinstance(item, dict) else None
            if ph is not None:
                readings.append(ph)
    ph = to_float(content.get("ph"), None) if measured else None
    return LitterAnalysis(
        urine_clumps=max(0, to_int(content.get("urine_bolus"), 0) or 0),
        soft_stools=max(0, to_int(content.get("soft_stools"), 0) or 0),
        hard_stools=max(0, to_int(content.get("hard_stools"), 0) or 0),
        ph=ph,
        ph_readings=tuple(readings) if measured else (),
    )


def of_session(session: dict[str, Any]) -> LitterAnalysis | None:
    """A visit card's analysis: its own content, else the latest step carrying one.

    The latest, because a visit can see more than one cleaning (an interrupted
    cycle restarted); the last finished analysis is the one that saw everything.
    """
    found = from_content(session.get("content"))
    if found is not None:
        return found
    steps = sorted(session.get("sub_events") or [], key=lambda e: e.get("ts") or 0)
    for step in reversed(steps):
        found = from_content(step.get("content"))
        if found is not None:
            return found
    return None
