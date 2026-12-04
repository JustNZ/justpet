"""A camera's live picture, through the panel -- and so through HA Ingress.

go2rtc already republishes a patched camera (`media/go2rtc.py`), but its API
listens on 127.0.0.1 inside the add-on and the device's own tserver URLs name
a LAN address. Neither reaches a phone away from home. This route hands out
go2rtc's HLS for ONE device's stream, under the panel, so anything that can
reach the panel -- the sidebar, or an app through Ingress with the owner's HA
login -- can watch it, and nothing else of go2rtc is exposed.

`GET /api/devices/{id}/live/stream.m3u8` starts it; go2rtc's playlist names its
parts relative to itself (`hls/playlist.m3u8?id=...`, `hls/segment.m4s?...`),
so they resolve back under this same route. Only those paths pass, and the
stream source is always this device's -- a caller cannot pick another `src`.
"""
from __future__ import annotations

import re

import aiohttp
from aiohttp import web

from petkit_local.media.go2rtc import API_ADDR, stream_name
from petkit_local.web.api._common import _device_or_404

#: go2rtc's HLS parts (fMP4 and TS flavours) and its still frame -- nothing else.
_ALLOWED = re.compile(
    r"^(stream\.m3u8|frame\.jpeg|hls/playlist\.m3u8|hls/segment\.(m4s|ts)|hls/init\.mp4)$")
#: The entry points that take a source; the parts carry go2rtc's own session id.
_TAKES_SRC = {"stream.m3u8", "frame.jpeg"}

_TIMEOUT = aiohttp.ClientTimeout(total=20)


async def api_live(request: web.Request) -> web.StreamResponse:
    d = _device_or_404(request)
    sup = request.app.get("go2rtc")
    if sup is None or not sup.stream_url_for(d):
        return web.json_response({"error": "no live stream for this device"}, status=404)
    path = request.match_info.get("path", "")
    if not _ALLOWED.match(path):
        return web.json_response({"error": "not a live stream path"}, status=404)

    query = {k: v for k, v in request.query.items() if k != "src"}
    if path in _TAKES_SRC:
        query["src"] = stream_name(d)
        if path == "stream.m3u8":
            # fMP4 segments: what AVPlayer plays best, and go2rtc's own advice.
            query.setdefault("mp4", "")

    url = f"http://{API_ADDR}/api/{path}"
    try:
        async with aiohttp.ClientSession(timeout=_TIMEOUT) as session, \
                session.get(url, params=query) as upstream:
            body = await upstream.read()
            headers = {"Cache-Control": "no-store"}
            ctype = upstream.headers.get("Content-Type")
            if ctype:
                headers["Content-Type"] = ctype
            return web.Response(status=upstream.status, body=body, headers=headers)
    except (aiohttp.ClientError, TimeoutError):
        return web.json_response({"error": "live stream unavailable"}, status=502)
