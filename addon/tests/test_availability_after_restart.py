"""After a restart every device starts `online=False` and HA is told so. The
first heartbeat must turn that back into "online" -- it once did not, because
the heartbeat handler set `online` itself before the middleware looked for the
flip, and every entity of a working feeder stayed unavailable."""
from __future__ import annotations

from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices.registry import DeviceRegistry
from petkit_local.ha.publisher import HAPublisher
from petkit_local.http.server import create_app
from tests._fakes import FakeMqttClient

HDR = {"X-Device": "id=100&sn=SN100"}


def _publisher(reg):
    pub = HAPublisher(reg, {})
    pub._client = FakeMqttClient()
    pub._connected = True
    return pub


def _avail(pub):
    return [p for t, p, _ in pub._client.published if t.endswith("/availability")]


async def test_a_heartbeat_after_a_restart_brings_ha_back_online():
    reg = DeviceRegistry()
    dev = reg.get_or_create(petkit_id=100, device_type="d4", serial_number="SN100")
    pub = _publisher(reg)
    await pub.publish_availability(dev)  # what the connect replay sends
    assert _avail(pub) == ["offline"]

    app = create_app(reg, {"api_url": "http://server/6/"})

    async def seen(device):
        await pub.publish_availability(device)

    app["on_device_seen"] = seen
    client = TestClient(TestServer(app))
    await client.start_server()
    try:
        await client.get("/6/poll/d4/heartbeat", headers=HDR)
        await client.get("/6/poll/d4/heartbeat", headers=HDR)
    finally:
        await client.close()
    # Online once, and not re-sent on every poll.
    assert _avail(pub) == ["offline", "online"]


async def test_a_new_ha_session_sends_availability_again():
    reg = DeviceRegistry()
    dev = reg.get_or_create(petkit_id=1, device_type="d4", serial_number="SN")
    dev.online = True
    pub = _publisher(reg)
    await pub.publish_availability(dev)
    await pub.publish_availability(dev)
    assert _avail(pub) == ["online"]
    pub._availability_sent.clear()  # what start() does on (re)connect
    await pub.publish_availability(dev)
    assert _avail(pub) == ["online", "online"]
