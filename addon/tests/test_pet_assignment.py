"""The owner's word on which cat a visit was, and the per-pet overview."""
import json
import tempfile

from tests.test_panel_media import _client, _midday, _panel


async def _visit(store, uid, ts, pet_id=None, pet_ref=None, weight=4000):
    await store.upsert_event({"event_uid": f"{uid}:10", "related_event": uid, "device_id": 1,
                              "device_type": "t5", "event_type": "10",
                              "event_kind": "toilet_visit", "ts": ts, "pet_id": pet_id,
                              "pet_ref": pet_ref,
                              "content_json": json.dumps({"pet_weight": weight,
                                                          "time_in": ts - 60, "time_out": ts})})
    await store.upsert_event({"event_uid": f"{uid}:9", "related_event": uid, "device_id": 1,
                              "device_type": "t5", "event_type": "9",
                              "event_kind": "toilet_visit", "ts": ts - 50, "pet_id": pet_id})


async def test_reassigning_a_visit_moves_the_whole_session_and_sticks():
    with tempfile.TemporaryDirectory() as tmp:
        app, reg, device, store, _r, pets, ha, _m = _panel(tmp)
        akari = await pets.create("Akari", device_ids=[1])
        mio = await pets.create("Mio", device_ids=[1])
        noon = _midday()
        await _visit(store, "v1", noon, akari["id"], akari["id"])
        c = await _client(app)
        try:
            tl = await (await c.get("/api/timeline")).json()
            sid = tl["sessions"][0]["id"]
            r = await c.post(f"/api/timeline/{sid}/pet", json={"pet_id": mio["id"]})
            assert (await r.json())["ok"]
            assert sorted(ha.pet_states) == sorted([akari["id"], mio["id"]]), \
                "both the old and the new cat are republished"
            s = (await (await c.get("/api/timeline")).json())["sessions"][0]
            assert s["pet_name"] == "Mio" and s["pet_manual"]
            # Binding Akari's id again must not take the visit back.
            await store.bind_pet_ref(akari["id"], akari["id"])
            s = (await (await c.get("/api/timeline")).json())["sessions"][0]
            assert s["pet_id"] == mio["id"]
            # "Nobody" sticks too, sub-events included.
            await c.post(f"/api/timeline/{sid}/pet", json={"pet_id": None})
            s = (await (await c.get("/api/timeline")).json())["sessions"][0]
            assert s["pet_id"] is None and s["pet_manual"]
            assert (await c.post(f"/api/timeline/{sid}/pet", json={"pet_id": 999})).status == 400
            assert (await c.post("/api/timeline/99999/pet", json={"pet_id": None})).status == 404
        finally:
            await c.close()


async def test_overview_sums_visits_and_guesses_feeders_by_name():
    with tempfile.TemporaryDirectory() as tmp:
        app, reg, device, store, _r, pets, ha, _m = _panel(tmp)
        feeder = reg.get_or_create(petkit_id=2, device_type="d4", serial_number="F")
        feeder.config.setdefault("local", {})["name"] = "Futterautomat Yuki"
        other = reg.get_or_create(petkit_id=3, device_type="d4", serial_number="G")
        other.config.setdefault("local", {})["name"] = "Yukimura"
        yuki = await pets.create("Yuki", device_ids=[1])
        noon = _midday()
        await _visit(store, "v1", noon, yuki["id"], weight=4231)
        await _visit(store, "v2", noon + 600, yuki["id"], weight=4200)
        c = await _client(app)
        try:
            body = await (await c.get("/api/pets/overview")).json()
            p = body["pets"][0]
            assert p["today"]["visits"] == 2
            assert p["latest_weight"] == 4200
            assert p["feeder_ids"] == [2] and p["feeders_auto"]
            await c.post(f"/api/pets/{yuki['id']}", json={"feeder_ids": []})
            p = (await (await c.get("/api/pets/overview")).json())["pets"][0]
            assert p["feeder_ids"] == [] and not p["feeders_auto"]
            await c.post(f"/api/pets/{yuki['id']}", json={"feeder_ids": None})
            p = (await (await c.get("/api/pets/overview")).json())["pets"][0]
            assert p["feeders_auto"]
        finally:
            await c.close()
