"""Renaming a device from the panel: stored panel-side, shown everywhere,
re-announced to HA, and never served to the device."""
from __future__ import annotations

import json

from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices.base import Device
from petkit_local.devices.ble import BLERegistry
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.web.hub import EventHub
from petkit_local.web.panel import create_panel_app


class FakePublisher:
    def __init__(self):
        self.announced = []
        self.removed = []

    async def publish_discovery(self, device):
        self.announced.append(device.label)

    async def unpublish_discovery(self, device):
        self.removed.append(device.petkit_id)


def _app():
    reg = DeviceRegistry()
    reg.get_or_create(petkit_id=1, device_type="d3", serial_number="SN")
    pub = FakePublisher()
    app = create_panel_app(reg, BLERegistry(), EventHub(),
                           {"api_url": "http://x/6/", "capture": False,
                            "capture_dir": "/nope"},
                           ha_publisher=pub)
    return app, reg, pub


async def _client(app):
    c = TestClient(TestServer(app))
    await c.start_server()
    return c


async def test_a_rename_is_stored_shown_and_announced_to_ha():
    app, reg, pub = _app()
    c = await _client(app)
    try:
        r = await c.post("/api/devices/1/name",
                         data=json.dumps({"name": "  Küche   Futter  "}))
        assert r.status == 200
        assert (await r.json())["label"] == "Küche Futter"
        assert pub.announced == ["Küche Futter"]

        summary = (await (await c.get("/api/devices")).json())
        dev = summary[0] if isinstance(summary, list) else summary["devices"][0]
        assert dev["name"] == "Küche Futter"
        assert dev["model"] == "Feeder D3"

        # Empty goes back to the model name.
        await c.post("/api/devices/1/name", data=json.dumps({"name": ""}))
        assert reg.get(1).label == ""
        assert "name" not in reg.get(1).config["local"]
    finally:
        await c.close()


async def test_a_non_string_name_is_refused():
    app, reg, _ = _app()
    c = await _client(app)
    try:
        r = await c.post("/api/devices/1/name", data=json.dumps({"name": 5}))
        assert r.status == 400
        assert reg.get(1).label == ""
    finally:
        await c.close()


def test_the_label_survives_a_restart_and_is_capped():
    d = Device(device_type="d4", petkit_id=7, serial_number="SN")
    d.set_label("x" * 200)
    assert len(d.label) == Device.LABEL_MAX
    assert Device.from_dict(json.loads(json.dumps(d.to_dict()))).label == d.label
    # Panel-only: never in the settings a device is served.
    assert "name" not in (d.config.get("settings") or {})


async def test_deleting_a_device_removes_its_ha_entities():
    """The delete route once looked up an app key nothing set, so HA kept
    every entity of a deleted device."""
    app, reg, pub = _app()
    c = await _client(app)
    try:
        r = await c.delete("/api/devices/1")
        assert r.status == 200
        assert pub.removed == [1]
    finally:
        await c.close()


async def test_ha_discovery_carries_the_owner_s_name_and_keeps_entity_ids():
    from petkit_local.ha.publisher import HAPublisher
    from tests._fakes import FakeMqttClient

    reg = DeviceRegistry()
    dev = reg.get_or_create(petkit_id=1, device_type="d3", serial_number="SN")
    pub = HAPublisher(reg, {})
    pub._client = FakeMqttClient()
    pub._connected = True

    await pub.publish_discovery(dev)
    # An empty payload is a retraction of an excluded entity, not a config.
    before = {json.loads(p)["unique_id"] for t, p, _ in pub._client.published
              if t.endswith("/config") and p}
    dev.set_label("Futter Küche")
    pub._client.published.clear()
    await pub.publish_discovery(dev)
    configs = [json.loads(p) for t, p, _ in pub._client.published
               if t.endswith("/config") and p]
    assert {c["device"]["name"] for c in configs} == {"Futter Küche"}
    assert {c["unique_id"] for c in configs} == before
