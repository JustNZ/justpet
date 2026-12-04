"""A face match too weak to believe counts as "not recognised", and a restart
does not blank the values that only events carry."""
import json

from petkit_local.devices.registry import DeviceRegistry
from petkit_local.events.migrations import backfill_event_rows
from petkit_local.events.normalize import (MIN_MATCH_SCORE, _extract_pet_ref,
                                           seed_derived_state)

# The live T5 visit (2026-12-03, 20:03) that put 4.18 kg on a 2.95 kg cat.
WEAK = {"pet_weight": 4180, "score_info": [{"id": 1, "score": 9}, {"id": 3, "score": 7}]}
STRONG = {"pet_weight": 2988, "score_info": [{"id": 1, "score": 61}, {"id": 3, "score": 25}]}


def test_a_coin_toss_match_is_nobody_and_a_real_one_is_kept():
    assert _extract_pet_ref(WEAK) is None
    assert _extract_pet_ref(STRONG) == 1
    at_floor = {"score_info": [{"id": 2, "score": MIN_MATCH_SCORE}]}
    assert _extract_pet_ref(at_floor) == 2


def test_an_unscored_identity_from_another_model_is_kept():
    assert _extract_pet_ref({"pet_id": 4}) == 4
    assert _extract_pet_ref({"score_info": [{"id": 4}]}) == 4


async def test_the_start_up_repair_unattributes_stored_weak_matches(event_store):
    weak = await event_store.upsert_event({
        "device_id": 5, "device_type": "t5", "event_type": "10", "event_kind": "toilet_visit",
        "ts": 100.0, "pet_ref": 1, "pet_id": 1, "content_json": json.dumps(WEAK)})
    strong = await event_store.upsert_event({
        "device_id": 5, "device_type": "t5", "event_type": "10", "event_kind": "toilet_visit",
        "ts": 200.0, "pet_ref": 1, "pet_id": 1, "content_json": json.dumps(STRONG)})
    await backfill_event_rows(event_store)
    rows = {r["id"]: r for r in await event_store.all_events()}
    assert rows[weak]["pet_ref"] is None and rows[weak]["pet_id"] is None
    assert rows[strong]["pet_ref"] == 1 and rows[strong]["pet_id"] == 1
    # And it does not rewrite the row again on the next start.
    assert await backfill_event_rows(event_store) == 0


def _t5():
    d = DeviceRegistry().get_or_create(petkit_id=5, device_type="t5", serial_number="SN")
    return d


def test_a_restart_restores_last_visit_weight_and_clean_from_their_own_events():
    d = _t5()
    rows = [
        {"event_type": "10", "ts": 1000.0, "content_json": json.dumps({"pet_weight": 2900})},
        {"event_type": "10", "ts": 2000.0, "content_json": json.dumps({"pet_weight": 4157})},
        {"event_type": "5", "ts": 1500.0, "content_json": "{}"},
        {"event_type": "9", "ts": 2500.0, "content_json": "{}"},  # a step, not a summary
    ]
    restored = seed_derived_state(d, rows)
    assert set(restored) == {"lastVisit", "petWeight", "lastClean"}
    assert d.state["lastVisit"].startswith("1970-01-01T00:33:20")
    assert d.state["petWeight"] == 4157
    assert d.state["lastClean"].startswith("1970-01-01T00:25:00")


def test_a_value_already_known_is_never_overwritten():
    d = _t5()
    d.state["lastVisit"] = "2026-12-03T20:00:00+00:00"
    d.state["petWeight"] = 3000
    seed_derived_state(d, [{"event_type": "10", "ts": 5.0,
                            "content_json": json.dumps({"pet_weight": 1})}])
    assert d.state["lastVisit"] == "2026-12-03T20:00:00+00:00"
    assert d.state["petWeight"] == 3000
