"""Who may do what in the panel: Home Assistant admins, and everybody else.

The add-on's sidebar entry is open to every Home Assistant user
(`panel_admin: false`), because a household wants everyone to see how the cats
are doing and to press Feed. The panel also flashes firmware, runs shell
commands on a litter box, forwards traffic to PetKit's cloud and deletes
recordings, and those stay with HA's admins. Every request gets one of two
roles:

* **admin** -- everything, as before.
* **user** -- what Home Assistant itself already lets a non-admin do with
  these devices: look at everything an owner page shows, and operate the
  devices through the same entities HA exposes on a dashboard (feed, clean,
  switches, schedules), plus look after the pets and say who a visit was.

The rule is an ALLOWLIST (`USER_ROUTES`), so a route added later is admin-only
until somebody decides otherwise. It is enforced here, on the server; the
panel hiding admin pages is convenience, not the protection.

Where the role comes from
------------------------
Home Assistant Ingress is the only way into the panel for a non-admin. The
Supervisor proxies each request with `X-Ingress-Path` and the signed-in user in
`X-Remote-User-Id`, and drops any such header the browser tried to send itself,
so the id cannot be forged from the sidebar. Whether that user is an admin is
asked of Home Assistant (`config/auth/list` over the Core WebSocket the
Supervisor proxies for us; needs `homeassistant_api`), and cached briefly.

A request WITHOUT `X-Ingress-Path` did not come through Ingress: the optional
direct port, or a plain container without Home Assistant. Both are documented
as unauthenticated full access already, so they stay admin. A request through
Ingress whose user cannot be resolved -- no id, Home Assistant unreachable --
is a user, never an admin: failing closed costs an admin a retry, failing open
hands a guest the patchers.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from typing import Any

import aiohttp
from aiohttp import web

log = logging.getLogger(__name__)

ADMIN = "admin"
USER = "user"

#: Request key holding the role, for handlers that answer differently per role.
ROLE_KEY = "panel_role"
#: App key holding the `HAUserDirectory` (None outside Home Assistant).
USERS = "ha_users"

INGRESS_HEADER = "X-Ingress-Path"
USER_ID_HEADER = "X-Remote-User-Id"

#: (method, route) pairs a non-admin may use. `route` is aiohttp's canonical
#: form of the registered path, exactly as `create_panel_app` spells it.
USER_ROUTES: frozenset[tuple[str, str]] = frozenset({
    # the app shell
    ("GET", "/"), ("GET", "/static"), ("GET", "/asset/{v}/js/{name}"),
    ("GET", "/api/info"), ("GET", "/api/ws"),
    # devices: look, and operate them as a Home Assistant dashboard would
    ("GET", "/api/home"), ("GET", "/api/devices"), ("GET", "/api/devices/{id}"),
    ("POST", "/api/devices/{id}/command"),
    ("POST", "/api/devices/{id}/schedule"),
    ("GET", "/api/devices/{id}/deferred-feed"), ("POST", "/api/devices/{id}/deferred-feed"),
    ("DELETE", "/api/devices/{id}/deferred-feed/{feed_id}"),
    ("GET", "/api/devices/{id}/feed-plan"), ("POST", "/api/devices/{id}/feed-plan"),
    ("POST", "/api/devices/{id}/feed-schedule/copy"),
    ("GET", "/api/devices/{id}/feed-profiles"), ("POST", "/api/devices/{id}/feed-profiles"),
    ("GET", "/api/devices/{id}/feed-stats"), ("GET", "/api/devices/{id}/feed-history.csv"),
    ("GET", "/api/devices/{id}/litter-stats"),
    ("GET", "/api/devices/{id}/talk"),
    # watching the camera, as a dashboard camera card would
    ("GET", "/api/devices/{id}/live/{path}"),
    ("GET", "/api/devices/{id}/sounds"), ("POST", "/api/devices/{id}/sounds/{sound_id}/play"),
    ("GET", "/api/ble"), ("POST", "/api/ble/{id}/command"),
    # history and its media
    ("GET", "/api/timeline"), ("GET", "/api/timeline/{id}"),
    ("POST", "/api/timeline/{id}/pet"),
    ("GET", "/api/media/thumb/{path}"), ("GET", "/api/media/{path}"),
    # pets: everything but deleting one and reaching out to PetKit
    ("GET", "/api/pets"), ("POST", "/api/pets"), ("GET", "/api/pets/unbound"),
    ("GET", "/api/pets/overview"), ("GET", "/api/pets/{id}/history"),
    ("GET", "/api/pets/{id}"), ("POST", "/api/pets/{id}"),
    ("GET", "/api/pets/{id}/avatar"), ("PUT", "/api/pets/{id}/avatar"),
    ("DELETE", "/api/pets/{id}/avatar"),
    ("GET", "/api/pets/{id}/faces"), ("POST", "/api/pets/{id}/faces"),
    ("DELETE", "/api/pets/{id}/faces/{face_id}"),
    ("GET", "/api/pets/{id}/faces/{face_id}/photo"),
    # the JustPet app's push notifications (web/api/push.py)
    ("POST", "/api/push/register"), ("POST", "/api/push/unregister"),
    ("POST", "/api/push/status"), ("POST", "/api/push/test"),
    ("GET", "/api/push/alerts"),
})

#: The command endpoint's raw `{"suffix", "payload"}` form publishes verbatim
#: to the device, bypassing the entities -- the protocol escape hatch, admin only.
_COMMAND_ROUTE = "/api/devices/{id}/command"


def _canonical(request: web.Request) -> str | None:
    info = request.match_info
    route = getattr(info, "route", None)
    resource = getattr(route, "resource", None)
    if resource is None:
        return None
    # `{path:.*}` is canonicalised without its regex.
    return resource.canonical


def user_may(method: str, route: str | None) -> bool:
    """Whether a non-admin may call `method route`. HEAD rides on GET."""
    if route is None:
        return True  # unmatched: the router answers 404 on its own
    method = "GET" if method == "HEAD" else method
    return (method, route) in USER_ROUTES


class HAUserDirectory:
    """Home Assistant's users and which of them are admins, cached briefly.

    One WebSocket round trip lists them all; the answer is kept for `ttl`
    seconds, and an id that is not in it (a user created a moment ago) causes
    one early refetch, at most every `min_refetch` seconds. When Home
    Assistant cannot be asked, the last good list is used for up to
    `stale_ttl`; after that nobody is an admin until it answers again.
    """

    def __init__(self, token: str, url: str = "ws://supervisor/core/websocket",
                 ttl: float = 60.0, min_refetch: float = 5.0,
                 stale_ttl: float = 600.0) -> None:
        self._token = token
        self._url = url
        self._ttl = ttl
        self._min_refetch = min_refetch
        self._stale_ttl = stale_ttl
        self._admins: dict[str, bool] = {}
        self._fetched_at = 0.0
        self._tried_at = 0.0
        self._lock = asyncio.Lock()

    @classmethod
    def from_env(cls) -> HAUserDirectory | None:
        token = os.environ.get("SUPERVISOR_TOKEN")
        return cls(token) if token else None

    async def is_admin(self, user_id: str) -> bool:
        now = time.monotonic()
        stale = now - self._fetched_at > self._ttl
        unknown = user_id not in self._admins and now - self._tried_at > self._min_refetch
        if stale or unknown:
            await self._refresh()
        if time.monotonic() - self._fetched_at > self._stale_ttl:
            return False
        return self._admins.get(user_id, False)

    async def _refresh(self) -> None:
        async with self._lock:
            self._tried_at = time.monotonic()
            try:
                users = await asyncio.wait_for(self._fetch(), timeout=10)
            except Exception as exc:  # noqa: BLE001 -- any failure means "ask later"
                log.warning("Could not read Home Assistant's users (%s); "
                            "keeping the last known roles", exc)
                return
            self._admins = parse_users(users)
            self._fetched_at = time.monotonic()

    async def _fetch(self) -> list[dict[str, Any]]:
        async with aiohttp.ClientSession() as session, session.ws_connect(self._url) as ws:
            await ws.receive_json()  # auth_required
            await ws.send_json({"type": "auth", "access_token": self._token})
            reply = await ws.receive_json()
            if reply.get("type") != "auth_ok":
                raise RuntimeError(f"auth refused: {reply.get('type')}")
            await ws.send_json({"id": 1, "type": "config/auth/list"})
            while True:
                msg = await ws.receive_json()
                if msg.get("id") == 1:
                    break
            if not msg.get("success"):
                raise RuntimeError(json.dumps(msg.get("error")))
            return msg.get("result") or []


def parse_users(users: list[dict[str, Any]]) -> dict[str, bool]:
    """`{user_id: is_admin}` from `config/auth/list`. The owner is an admin."""
    out: dict[str, bool] = {}
    for u in users:
        if not isinstance(u, dict) or not u.get("id"):
            continue
        groups = u.get("group_ids") or []
        out[str(u["id"])] = bool(u.get("is_owner")) or "system-admin" in groups
    return out


async def role_of(request: web.Request) -> str:
    """The role of the person behind `request` (see the module docstring)."""
    if INGRESS_HEADER not in request.headers:
        return ADMIN
    user_id = request.headers.get(USER_ID_HEADER)
    directory: HAUserDirectory | None = request.app.get(USERS)
    if not user_id or directory is None:
        return USER
    return ADMIN if await directory.is_admin(user_id) else USER


def is_admin(request: web.Request) -> bool:
    return request.get(ROLE_KEY, ADMIN) == ADMIN


def _forbidden() -> web.Response:
    return web.json_response({"error": "admin_only"}, status=403)


@web.middleware
async def role_middleware(request: web.Request, handler: Any) -> web.StreamResponse:
    role = await role_of(request)
    request[ROLE_KEY] = role
    if role == ADMIN:
        return await handler(request)
    route = _canonical(request)
    if not user_may(request.method, route):
        return _forbidden()
    if route == _COMMAND_ROUTE:
        try:
            body = await request.json()
        except (ValueError, UnicodeDecodeError):
            body = None
        if isinstance(body, dict) and ("suffix" in body or "payload" in body):
            return _forbidden()
    return await handler(request)
