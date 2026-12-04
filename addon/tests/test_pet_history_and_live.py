"""The two routes behind the app's pet profile and live view.

`/api/pets/{id}/history` sums one cat's days across every box and her
feeders; `/api/devices/{id}/live/...` hands out ONE device's go2rtc HLS and
nothing else of go2rtc.
"""
from __future__ import annotations

import time

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from petkit_local.devices import feed_plan
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.events.litter_analysis import LitterAnalysis
from petkit_local.events.visits import LitterVisit
from petkit_local.web.api import live as live_api
from petkit_local.web.api import pet_overview
from petkit_local.web.hub import EventHub
from petkit_local.web.panel import create_panel_app

CFG = {"api_url": "http://x/6/", "capture": False, "capture_dir": "/nope"}


async def _client(app):
    c = TestClient(TestServer(app))
    await c.start_server()
    return c


# --- history -----------------------------------------------------------------

async def test_history_sums_her_days_and_leaves_others_out(pet_registry, event_store, monkeypatch):
    akari = await pet_registry.create("Akari")
    mio = await pet_registry.create("Mio")
    today = feed_plan.local_midnight(time.time(), 0)
    soft = LitterAnalysis(urine_clumps=1, soft_stools=1, hard_stools=0, ph=7.0)

    async def visits(store, since, until=None, device_id=None):
        return [
            LitterVisit(10, akari["id"], today + 3600, 4200, 60, soft),
            LitterVisit(10, akari["id"], today + 7200, 1740, 50, None),  # two paws
            LitterVisit(10, akari["id"], today + 9000, 4300, 70, None),
            LitterVisit(10, mio["id"], today + 4000, 2900, 40, soft),
            LitterVisit(10, akari["id"], today - 86400 + 600, 4100, 55, None),
        ]

    monkeypatch.setattr(pet_overview, "litter_visits", visits)
    app = create_panel_app(DeviceRegistry(), None, EventHub(), CFG, event_store)
    app["pet_registry"] = pet_registry
    app["event_store"] = event_store
    c = await _client(app)
    try:
        body = await (await c.get(f"/api/pets/{akari['id']}/history?days=2")).json()
    finally:
        await c.close()

    yesterday, day = body["days"]
    assert day["visits"] == 3 and yesterday["visits"] == 1
    assert day["weight"] == 4200            # the median ignores the 1.74 kg reading
    assert (day["analysed"], day["soft_stools"], day["urine_clumps"]) == (1, 1, 1)
    assert yesterday["analysed"] == 0       # unknown, not "firm"


async def test_history_of_an_unknown_pet_is_404(pet_registry, event_store):
    app = create_panel_app(DeviceRegistry(), None, EventHub(), CFG, event_store)
    app["pet_registry"] = pet_registry
    c = await _client(app)
    try:
        assert (await c.get("/api/pets/999/history")).status == 404
    finally:
        await c.close()


# --- live --------------------------------------------------------------------

class _Supervisor:
    def __init__(self, serving: bool):
        self.serving = serving

    def stream_url_for(self, device):
        return "rtsp://host:8554/x" if self.serving else ""


async def _go2rtc(seen: list):
    async def handler(request):
        seen.append((request.path, dict(request.query)))
        if request.path.endswith(".m3u8"):
            return web.Response(text="#EXTM3U\nhls/playlist.m3u8?id=abc\n",
                                content_type="application/vnd.apple.mpegurl")
        return web.Response(body=b"\x00\x01", content_type="video/iso.segment")

    upstream = web.Application()
    upstream.router.add_route("*", "/{path:.*}", handler)
    server = TestServer(upstream)
    await server.start_server()
    return server


async def _live_app(monkeypatch, serving=True):
    seen: list = []
    upstream = await _go2rtc(seen)
    monkeypatch.setattr(live_api, "API_ADDR", f"{upstream.host}:{upstream.port}")
    reg = DeviceRegistry()
    dev = reg.get_or_create(petkit_id=10, device_type="t5", serial_number="SN10")
    app = create_panel_app(reg, None, EventHub(), CFG, None)
    app["go2rtc"] = _Supervisor(serving)
    return await _client(app), upstream, seen, dev


async def test_the_playlist_is_this_devices_stream_whatever_src_is_asked(monkeypatch):
    c, upstream, seen, dev = await _live_app(monkeypatch)
    try:
        r = await c.get(f"/api/devices/{dev.petkit_id}/live/stream.m3u8?src=someone_else")
        assert r.status == 200
        assert "hls/playlist.m3u8?id=abc" in await r.text()
        path, query = seen[-1]
        assert path == "/api/stream.m3u8"
        assert query["src"] == live_api.stream_name(dev)
        assert "mp4" in query

        r = await c.get(f"/api/devices/{dev.petkit_id}/live/hls/segment.m4s?id=abc&n=3")
        assert r.status == 200 and await r.read() == b"\x00\x01"
        assert seen[-1] == ("/api/hls/segment.m4s", {"id": "abc", "n": "3"})
    finally:
        await c.close()
        await upstream.close()


async def test_nothing_else_of_go2rtc_passes(monkeypatch):
    c, upstream, seen, dev = await _live_app(monkeypatch)
    try:
        for path in ("streams", "config", "../api/streams", "hls/../streams", "webrtc"):
            assert (await c.get(f"/api/devices/{dev.petkit_id}/live/{path}")).status == 404
        assert seen == []
    finally:
        await c.close()
        await upstream.close()


async def test_a_device_without_a_stream_has_no_live_view(monkeypatch):
    c, upstream, seen, dev = await _live_app(monkeypatch, serving=False)
    try:
        assert (await c.get(f"/api/devices/{dev.petkit_id}/live/stream.m3u8")).status == 404
        assert seen == []
    finally:
        await c.close()
        await upstream.close()
