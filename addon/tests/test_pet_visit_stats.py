"""A pet's HA sensors, read from the shared visit list (events/visits.py)."""
from petkit_local.events.visits import litter_visits, pet_summary
from petkit_local.utils.timeutil import local_day_bounds


async def _stats(store, pet_id, now):
    return pet_summary(await litter_visits(store, 0), pet_id, now)


async def test_stats_empty_for_pet_with_no_visits(event_store):
    store = event_store
    stats = await _stats(store, 1, 1000.0)
    assert stats == {
        "last_visit_ts": None, "visits_today": 0,
        "last_visit_weight": None, "last_visit_duration": None,
        "last_device_id": None,
    }


async def test_stats_pick_latest_visit_and_weight(event_store):
    store = event_store
    await store.upsert_event({"device_id": 5, "event_type": "pet_out", "event_kind": "toilet_visit",
                              "pet_id": 1, "ts": 100.0, "content_json": '{"pet_weight": 2200}'})
    await store.upsert_event({"device_id": 5, "event_type": "pet_out", "event_kind": "toilet_visit",
                              "pet_id": 1, "ts": 200.0, "content_json": '{"pet_weight": 2300}'})
    stats = await _stats(store, 1, 300.0)
    assert stats["last_visit_ts"] == 200.0
    assert stats["last_visit_weight"] == 2300.0
    assert stats["last_device_id"] == 5


async def test_stats_computes_duration_from_paired_pet_in(event_store):
    store = event_store
    await store.upsert_event({"device_id": 5, "event_type": "pet_in", "event_kind": "toilet_visit",
                              "related_event": "r1", "ts": 100.0})
    await store.upsert_event({"device_id": 5, "event_type": "pet_out", "event_kind": "toilet_visit",
                              "pet_id": 1, "related_event": "r1", "ts": 156.0})
    stats = await _stats(store, 1, 200.0)
    assert stats["last_visit_duration"] == 56.0


async def test_a_visit_is_reported_in_whole_seconds_and_whole_grams(event_store):
    """Both stamps are report ARRIVAL times, so the sub-second part of their
    difference is transport latency rather than time the cat spent in the box —
    `codes.py` measures a 3.8s median for `ts - start_time` on this kind of
    pair. Subtracting them raw published "57.317591428756714 s" to Home
    Assistant: fifteen digits of precision the inputs cannot support.

    The weight beside it had the same shape in miniature. All 58 `pet_weight`
    values in the captures are integers, so `float()` was inventing the `.0`.
    """
    store = event_store
    await store.upsert_event({"device_id": 5, "event_type": "pet_in", "event_kind": "toilet_visit",
                              "related_event": "r1", "ts": 1000.0})
    await store.upsert_event({"device_id": 5, "event_type": "pet_out", "event_kind": "toilet_visit",
                              "pet_id": 1, "related_event": "r1", "ts": 1057.317591428756714,
                              "content_json": '{"pet_weight": 2223}'})
    stats = await _stats(store, 1, 2000.0)

    assert stats["last_visit_duration"] == 57
    assert isinstance(stats["last_visit_duration"], int)
    assert stats["last_visit_weight"] == 2223
    assert isinstance(stats["last_visit_weight"], int)


async def test_stats_visits_today_counts_only_same_local_day(event_store):
    """The boundary is LOCAL midnight, not UTC.

    Timestamps are derived from `local_day_bounds` rather than written as
    multiples of 86400, so this passes in any developer's timezone. Hardcoding
    them assumed a UTC boundary, and on a UTC+2 machine the "previous day"
    event landed inside the same local day and the count came out at 3.
    """
    store = event_store
    now = 86400.0 * 100 + 43200  # midday of an arbitrary day
    day_start, _, _ = local_day_bounds(now=now)
    for ts in (day_start + 10, day_start + 20, day_start - 100):
        await store.upsert_event({"device_id": 5, "event_type": "pet_out",
                                  "event_kind": "toilet_visit", "pet_id": 1, "ts": ts})
    stats = await _stats(store, 1, now)
    assert stats["visits_today"] == 2


async def test_stats_ignore_other_pets_and_non_visit_events(event_store):
    store = event_store
    await store.upsert_event({"device_id": 5, "event_type": "pet_out", "event_kind": "toilet_visit",
                              "pet_id": 2, "ts": 100.0})  # different pet
    await store.upsert_event({"device_id": 5, "event_type": "clean_over", "event_kind": "cleaning",
                              "pet_id": 1, "ts": 150.0})  # not a toilet_visit
    stats = await _stats(store, 1, 200.0)
    assert stats["last_visit_ts"] is None
    assert stats["visits_today"] == 0


async def test_a_t5_visit_takes_its_duration_from_its_own_time_in_and_time_out(event_store):
    """A T5 on HTTP sends one code-10 summary carrying `time_in`/`time_out` and
    never the semantic `pet_in` the pairing looks for. Reading only the pairing
    left every pet's Last Visit Duration unknown in HA (seen live 2026-12-03)."""
    await event_store.upsert_event({
        "device_id": 5, "device_type": "t5", "event_type": "10", "event_kind": "toilet_visit",
        "pet_id": 1, "related_event": "r1", "ts": 1800.0,
        "content_json": '{"pet_weight": 2988, "time_in": 1720, "time_out": 1795}'})
    stats = await _stats(event_store, 1, 2000.0)
    assert stats["last_visit_duration"] == 75


async def test_a_visit_counts_once_however_many_of_its_reports_name_the_cat(event_store):
    """The HA sensor used to count toilet ROWS: a T5 visit's mid-visit weight
    sample (code 9) and its summary (code 10) both carry the cat, so one
    visit read as two in HA and as one on the panel."""
    for etype, ts in (("9", 1750.0), ("10", 1800.0)):
        await event_store.upsert_event({
            "device_id": 5, "device_type": "t5", "event_type": etype,
            "event_kind": "toilet_visit", "pet_id": 1, "related_event": "r1", "ts": ts,
            "content_json": '{"pet_weight": 2988, "time_in": 1720, "time_out": 1795}'})
    visits = await litter_visits(event_store, 0)
    assert len(visits) == 1
    assert pet_summary(visits, 1, 2000.0)["visits_today"] == 1


async def test_ha_the_pets_page_and_the_box_page_count_the_same_visits(event_store):
    """One source for all three: a visit whose cat only a step named, and
    a visit with no summary at all, count everywhere or nowhere."""
    from tests.test_panel_media import _client, _midday, _panel
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        app, _reg, _device, store, *_, pet_registry, _ha, _m = _panel(tmp)
        noon = _midday()
        cat = await pet_registry.create("Appka", device_ids=[1])
        rows = [
            # summary without the cat, the sample before it names her
            ("a", "9", noon, cat["id"]), ("a", "10", noon + 60, None),
            # an ordinary visit
            ("b", "10", noon + 600, cat["id"]),
        ]
        for rel, etype, ts, pid in rows:
            await store.upsert_event({
                "event_uid": f"{rel}{etype}", "device_id": 1, "device_type": "t5",
                "event_type": etype, "event_kind": "toilet_visit", "ts": ts,
                "related_event": rel, "pet_id": pid, "content_json": "{}"})
        c = await _client(app)
        try:
            box = await (await c.get("/api/devices/1/litter-stats?days=7")).json()
            overview = await (await c.get("/api/pets/overview")).json()
        finally:
            await c.close()
        ha = pet_summary(await litter_visits(store, 0), cat["id"], noon + 3600)
        on_box = next(p for p in box["pets"] if p["pet_id"] == cat["id"])
        on_pets = next(p for p in overview["pets"] if p["id"] == cat["id"])
        assert on_box["visits_today"] == on_pets["today"]["visits"] == ha["visits_today"] == 2
