"""`/api/devices/{id}/litter-stats`: visits, weights and durations per cat."""
import json
import tempfile

from tests.test_panel_media import _client, _midday, _panel


async def _visit(store, uid, ts, pet_id=None, weight=None, duration=None):
    content = {}
    if weight is not None:
        content["pet_weight"] = weight
    if duration is not None:
        content["time_in"], content["time_out"] = ts - duration, ts
    await store.upsert_event({"event_uid": uid, "device_id": 1, "device_type": "t5",
                              "event_type": "10", "event_kind": "toilet_visit", "ts": ts,
                              "related_event": uid, "pet_id": pet_id,
                              "content_json": json.dumps(content)})


async def test_visits_are_counted_and_weighed_per_cat():
    with tempfile.TemporaryDirectory() as tmp:
        app, reg, device, store, *_ , pet_registry, _ha, _m = _panel(tmp)
        noon = _midday()
        appka = await pet_registry.create("Appka", device_ids=[1])
        await _visit(store, "a1", noon, appka["id"], 4200, 60)
        await _visit(store, "a2", noon + 600, appka["id"], 4300, 120)
        await _visit(store, "a0", noon - 86400 * 3, appka["id"], 4000)
        await _visit(store, "a3", noon + 900, appka["id"], 120)   # scale not settled
        await _visit(store, "u1", noon + 60)
        c = await _client(app)
        try:
            body = await (await c.get("/api/devices/1/litter-stats?days=7")).json()
        finally:
            await c.close()
        assert body["days"] == 7
        first, unknown = body["pets"]
        assert first["pet_name"] == "Appka" and unknown["pet_id"] is None
        assert first["visits"] == 4 and first["visits_today"] == 3
        assert first["latest_weight"] == 4300
        assert first["avg_weight"] == round((4200 + 4300 + 4000) / 3)
        assert first["weight_change"] == 4250 - 4000
        assert len(first["days"]) == 7 and first["days"][-1]["visits"] == 3
        assert unknown["visits"] == 1 and unknown["latest_weight"] is None


async def test_a_feeder_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp, device_type="d4")
        c = await _client(app)
        try:
            assert (await c.get("/api/devices/1/litter-stats")).status == 400
        finally:
            await c.close()
