"""A Bluetooth accessory relayed by a plain-HTTP feeder (D3/D4).

The bodies below are verbatim from a D3 (fw 1.462) relaying a CTW3,
captured 2026-12-01: the heartbeat delivered `connect`, and the D3 answered
with dev_event_report 51, 52 and 53.
"""
import json
import tempfile
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices.ble import BLERegistry
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.events.store import EventStore
from petkit_local.http.handlers.heartbeat import _to_heartbeat_content
from petkit_local.http.server import create_app
from petkit_local.mqtt import ble_relay
from petkit_local.mqtt.ble_relay import BLERelay, queue_http_ble_polls
from petkit_local.web.hub import EventHub

CONFIG = {"api_url": "http://server/6/", "mqtt_port": 1883, "proxy_mode": False,
          "proxy_upstream": "", "proxy_block_run_cmd": True, "capture": False}
HDR = {"X-Device": "id=400003115&sn=SN-D3"}
MAC = "a4c138b6623e"

RELAY_START = ('event_type=51&event_id=400003115_1796099577&timestamp=1796099577&content='
               '{"start_time":1796099577,"start_reason":2,"action":1,'
               '"device":{"mac":"a4c138b6623e","type":24}}&state=%7B%22state%22%3A0%7D')
RELAY_OVER = ('event_type=52&event_id=400003115_1796099581&timestamp=1796099581&content='
              '{"start_time":1796099581,"start_reason":2,"result":0,"action":1,'
              '"device":{"mac":"a4c138b6623e","type":24}}&state=%7B%22state%22%3A2%7D')
STATUS_230 = ('event_type=53&event_id=400003115_1796099684&timestamp=1796099684&content='
              '{"payload":[{"cmd":230,"data":"AQECAgAAAAAAAAqdIkkBAAAgLAAU6RBpZAD%2BBvkGAwMAGQ4Q'
              'AQIAAAEB"}],"device":{"type":24,"mac":"a4c138b6623e"}}')


class _Bridge:
    """Just enough bridge for `BLERelay`: no broker, so nothing is published."""
    connected = False

    def __init__(self, reg, ble):
        self.relay = BLERelay(self, reg, ble)

    async def handle_ble_response(self, device, params):
        await self.relay._handle_ble_response(device, params)


async def _client(tmp):
    reg = DeviceRegistry()
    d3 = reg.get_or_create(petkit_id=400003115, device_type="d3", serial_number="SN-D3")
    ble = BLERegistry()
    ble.register(ble_type="ctw3", petkit_id=900001, mac=MAC.upper(), link_with=d3.petkit_id)
    store = EventStore(Path(tmp) / "petkit.db")
    app = create_app(reg, dict(CONFIG))
    app["event_store"] = store
    app["event_hub"] = EventHub()
    app["ble_registry"] = ble
    app["bridge"] = _Bridge(reg, ble)
    app["config"]["data_dir"] = tmp
    client = TestClient(TestServer(app))
    await client.start_server()
    return client, d3, ble, store


async def test_a_d3_relayed_ctw3_status_is_decoded_and_kept_off_the_timeline():
    with tempfile.TemporaryDirectory() as tmp:
        client, d3, ble, store = await _client(tmp)
        try:
            for body in (RELAY_START, RELAY_OVER, STATUS_230):
                r = await client.post("/6/d3/dev_event_report", data=body, headers={
                    **HDR, "Content-Type": "application/x-www-form-urlencoded"})
                assert r.status == 200
                assert (await r.json())["result"] == "success"
            fountain = ble.get(900001)
            assert fountain.last_seen, "the cmd 230 frame was not applied"
            assert fountain.state.get("states") or fountain.state.get("consumables")
            # Plumbing, like the MQTT twins: none of it is a Timeline event.
            assert await store.query_timeline(device_id=d3.petkit_id) == []
        finally:
            await client.close()


async def test_the_heartbeat_polls_a_relayed_accessory_once_per_interval():
    reg = DeviceRegistry()
    d3 = reg.get_or_create(petkit_id=400003115, device_type="d3", serial_number="SN-D3")
    ble = BLERegistry()
    ble.register(ble_type="ctw3", petkit_id=900001, mac=MAC.upper(), link_with=d3.petkit_id,
                 interval=240, secret="0000000000000000")
    ble_relay._http_poll_ts.clear()
    # No secret known: the parent is not sent off on a link that cannot work.
    assert queue_http_ble_polls(d3, ble, now=500.0) == 0
    ble.get(900001).secret = "a1b2c3d4e5f60708"
    assert queue_http_ble_polls(d3, ble, now=1000.0) == 1
    assert queue_http_ble_polls(d3, ble, now=1100.0) == 0
    assert queue_http_ble_polls(d3, ble, now=1300.0) == 1
    cmd = json.loads(_to_heartbeat_content(d3.pop_commands()[0]))
    # The shape the D3 was seen to obey.
    assert cmd["msgType"] == 2 and cmd["type"] == "connect"
    assert cmd["payload"]["connect_action"] == 1 and cmd["payload"]["time"] == 30
    assert cmd["payload"]["device"] == {"type": 24, "mac": MAC}
    # An MQTT parent is polled by `BLERelay`, not here.
    d3.mqtt_connected = True
    assert queue_http_ble_polls(d3, ble, now=9999.0) == 0


async def test_a_write_waits_for_the_link_and_is_resent_when_it_is_up():
    from petkit_local.mqtt.ble_relay import queue_http_ble_write

    with tempfile.TemporaryDirectory() as tmp:
        client, d3, ble, store = await _client(tmp)
        try:
            ble_relay._http_pending_writes.clear()
            assert queue_http_ble_write(d3, ble.get(900001), 221, b"\x01\x02")
            first = [json.loads(_to_heartbeat_content(x)) for x in d3.pop_commands()]
            assert [x["type"] for x in first] == ["connect", "ble"]
            # Plain base64 in the JSON, not the urlencoded "%2Bvz9..." form.
            data = first[1]["payload"]["payload"]["data"]
            assert data.startswith("+vz9") and "%" not in data
            # The D3 reports the link up (52, action=1, result=0) ...
            r = await client.post("/6/d3/dev_event_report", data=RELAY_OVER, headers={
                **HDR, "Content-Type": "application/x-www-form-urlencoded"})
            assert r.status == 200
            # ... and the write goes out again, once.
            again = [json.loads(_to_heartbeat_content(x)) for x in d3.pop_commands()]
            assert [x["type"] for x in again] == ["ble"]
            assert again[0]["payload"] == first[1]["payload"]
            await client.post("/6/d3/dev_event_report", data=RELAY_OVER, headers={
                **HDR, "Content-Type": "application/x-www-form-urlencoded"})
            assert d3.pop_commands() == []
        finally:
            await client.close()
