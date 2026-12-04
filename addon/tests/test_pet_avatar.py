"""A pet's profile picture: stored apart from the recognition photos.

The point of the feature is the separation. A face is fed to the device's NPU;
the avatar is only ever shown back to people. These tests pin both halves: the
picture round-trips through the panel API, and choosing one never adds a face.
"""
from __future__ import annotations

import os

import pytest
from aiohttp.test_utils import TestClient, TestServer

from petkit_local.ai.pets import MAX_AVATAR_BYTES, PetRegistry
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.web.hub import EventHub
from petkit_local.web.panel import create_panel_app

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


async def _panel(pet_registry, store):
    cfg = {"api_url": "http://x/6/", "capture": False, "capture_dir": "/nope"}
    app = create_panel_app(DeviceRegistry(), None, EventHub(), cfg, store)
    app["pet_registry"] = pet_registry
    app["event_store"] = store
    client = TestClient(TestServer(app))
    await client.start_server()
    return client


async def test_an_avatar_round_trips_and_is_listed(pet_registry: PetRegistry, event_store):
    pet = await pet_registry.create("Akari")
    c = await _panel(pet_registry, event_store)
    try:
        r = await c.put(f"/api/pets/{pet['id']}/avatar", data=JPEG)
        assert r.status == 200
        url = (await r.json())["avatar_url"]
        assert url.startswith(f"api/pets/{pet['id']}/avatar?v=")

        r = await c.get(f"/{url}")
        assert r.status == 200
        assert await r.read() == JPEG

        listed = (await (await c.get("/api/pets")).json())["pets"][0]
        assert listed["avatar_url"] == url
        detail = (await (await c.get(f"/api/pets/{pet['id']}")).json())["pet"]
        assert detail["avatar_url"] == url
    finally:
        await c.close()


async def test_choosing_an_avatar_never_adds_a_recognition_photo(
        pet_registry: PetRegistry, event_store):
    pet = await pet_registry.create("Mio")
    c = await _panel(pet_registry, event_store)
    try:
        assert (await c.put(f"/api/pets/{pet['id']}/avatar", data=JPEG)).status == 200
    finally:
        await c.close()
    assert await pet_registry.faces(pet["id"]) == []


async def test_a_new_format_replaces_the_old_file(pet_registry: PetRegistry):
    pet = await pet_registry.create("Yuki")
    assert await pet_registry.set_avatar(pet["id"], JPEG)
    jpg = pet_registry.avatar_path(pet["id"])
    assert await pet_registry.set_avatar(pet["id"], PNG)
    png = pet_registry.avatar_path(pet["id"])
    assert png.endswith(".png") and not os.path.exists(jpg)


@pytest.mark.parametrize("data", [b"", b"GIF89a....", b"\xff\xd8\xff" + b"\x00" * MAX_AVATAR_BYTES])
async def test_anything_but_a_modest_jpeg_or_png_is_refused(
        pet_registry: PetRegistry, event_store, data):
    pet = await pet_registry.create("Akari")
    c = await _panel(pet_registry, event_store)
    try:
        r = await c.put(f"/api/pets/{pet['id']}/avatar", data=data)
        assert r.status == 400
    finally:
        await c.close()
    assert pet_registry.avatar_path(pet["id"]) is None


async def test_the_card_photo_prefers_the_avatar_over_the_first_face(
        pet_registry: PetRegistry, event_store):
    from petkit_local.web.api._common import _pet_fields, _pets_by_id

    pet = await pet_registry.create("Akari")
    await pet_registry.add_face(pet["id"], JPEG)

    class _Req(dict):
        app = {"pet_registry": pet_registry}

    pets = await _pets_by_id(_Req())
    assert "/faces/" in _pet_fields(pets, pet["id"])["pet_photo_url"]

    await pet_registry.set_avatar(pet["id"], PNG)
    pets = await _pets_by_id(_Req())
    assert "/avatar?v=" in _pet_fields(pets, pet["id"])["pet_photo_url"]


async def test_deleting_the_avatar_or_the_pet_removes_the_file(
        pet_registry: PetRegistry, event_store):
    pet = await pet_registry.create("Mio")
    c = await _panel(pet_registry, event_store)
    try:
        await c.put(f"/api/pets/{pet['id']}/avatar", data=JPEG)
        r = await c.delete(f"/api/pets/{pet['id']}/avatar")
        assert (await r.json())["ok"] is True
        assert (await c.get(f"/api/pets/{pet['id']}/avatar")).status == 404
    finally:
        await c.close()

    await pet_registry.set_avatar(pet["id"], JPEG)
    path = pet_registry.avatar_path(pet["id"])
    await pet_registry.delete(pet["id"])
    assert not os.path.exists(path)


async def test_an_unknown_pet_has_no_avatar_to_set(pet_registry: PetRegistry, event_store):
    c = await _panel(pet_registry, event_store)
    try:
        assert (await c.put("/api/pets/999/avatar", data=JPEG)).status == 404
    finally:
        await c.close()
