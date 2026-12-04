"""The T5's own waste analysis, and what is built on it.

`REAL` is the `clean_over` content a live T5 reported on 2026-12-04 (clay
litter, Urine pH Detection on), trimmed to the analysis and its neighbours.
"""
from __future__ import annotations

from petkit_local.events import pet_health
from petkit_local.events.litter_analysis import from_content, of_session
from petkit_local.events.pet_health import DAY, Visit, assess
from petkit_local.events.visits import from_sessions

REAL = {
    "start_reason": 0, "result": 0, "err": "NULL", "litter_weight": 7036,
    "litter_percent": 100, "relate_event": "4_496870903_1796407468",
    "ph_reason": 0, "ph": 7, "urine_bolus": 1, "soft_stools": 1, "hard_stools": 0,
    "detection_info": [{"index": i, "ph": 7} for i in range(1, 6)],
}


def test_the_captured_report_reads_as_it_was_sent():
    a = from_content(REAL)
    assert (a.urine_clumps, a.soft_stools, a.hard_stools) == (1, 1, 0)
    assert a.ph == 7.0
    assert a.ph_readings == (7.0,) * 5


def test_a_report_without_the_fields_is_not_an_analysis():
    without = {k: v for k, v in REAL.items()
               if k not in ("ph", "urine_bolus", "soft_stools", "hard_stools", "detection_info")}
    assert from_content(without) is None
    assert from_content(None) is None
    assert from_content("garbage") is None


def test_a_not_measured_status_drops_the_ph_but_keeps_the_counts():
    a = from_content({**REAL, "ph_reason": 5})
    assert a.ph is None and a.ph_readings == ()
    assert a.soft_stools == 1


def test_device_garbage_degrades_instead_of_raising():
    a = from_content({"urine_bolus": "x", "soft_stools": -3, "ph": "nan?",
                      "detection_info": [None, {"ph": "7"}, "y"]})
    assert (a.urine_clumps, a.soft_stools, a.hard_stools) == (0, 0, 0)
    assert a.ph_readings == (7.0,)


def test_a_visit_takes_the_latest_cleaning_that_carried_an_analysis():
    session = {"kind": "visit", "content": {"pet_weight": 4200}, "sub_events": [
        {"ts": 10, "content": {**REAL, "soft_stools": 0}},
        {"ts": 30, "content": {"result": 0}},
        {"ts": 20, "content": {**REAL, "soft_stools": 2}},
    ]}
    assert of_session(session).soft_stools == 2


def test_visits_carry_their_analysis():
    sessions = [
        {"kind": "visit", "display_ts": 100, "pet_id": 1, "weight": 4200,
         "sub_events": [{"ts": 101, "content": REAL}]},
        {"kind": "visit", "display_ts": 200, "pet_id": 1, "weight": 4200, "sub_events": []},
    ]
    first, second = from_sessions(sessions)
    assert first.analysis.soft_stools == 1
    assert second.analysis is None


# --- the health sign --------------------------------------------------------

NOW = 1_800_000_000.0


def _v(days_ago: float, soft: int | None, urine: int = 0) -> Visit:
    return Visit(at=NOW - days_ago * DAY, weight=4200,
                 soft_stools=soft, hard_stools=0 if soft is not None else None,
                 urine_clumps=urine if soft is not None else None)


def test_soft_stool_is_raised_against_her_own_firm_baseline():
    firm_past = [_v(d, 0) for d in range(3, 15)]
    recent = [_v(0.2, 1), _v(1.1, 1)]
    h = assess(firm_past + recent, NOW)
    assert h.alerts["soft_stool"] is True
    assert h.soft_stools_7d == 2


def test_a_cat_whose_stool_is_often_soft_is_not_flagged_for_it():
    usual = [_v(d, 1 if d % 2 else 0) for d in range(3, 15)]
    h = assess(usual + [_v(0.2, 1), _v(1.1, 1)], NOW)
    assert h.alerts["soft_stool"] is False


def test_no_sign_without_history_and_unanalysed_visits_do_not_count():
    h = assess([_v(0.2, 1), _v(1.1, 1)] + [_v(d, None) for d in range(3, 15)], NOW)
    assert h.alerts["soft_stool"] is False


def test_figures_are_unknown_until_a_visit_was_analysed():
    h = assess([_v(1, None)], NOW)
    assert h.soft_stools_7d is None and h.urine_clumps_today is None
    h = assess([_v(0.01, 0, urine=2), _v(3, 1)], NOW)
    assert h.urine_clumps_today == 2
    assert h.soft_stools_7d == 1


def test_the_new_sign_is_one_of_the_alerts():
    assert "soft_stool" in pet_health.ALERTS
