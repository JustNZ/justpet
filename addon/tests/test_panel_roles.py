"""Admins and household members in the panel (web/roles.py)."""
import tempfile

from petkit_local.web.api.logs import _refresh_signal
from petkit_local.web.roles import (
    USER_ROUTES, USERS, HAUserDirectory, parse_users, user_may,
)
from tests.test_panel_media import _client, _panel

INGRESS = {"X-Ingress-Path": "/api/hassio_ingress/abc"}


class _Directory:
    def __init__(self, admins):
        self.admins = admins

    async def is_admin(self, user_id):
        return user_id in self.admins


def _as(user_id=None):
    h = dict(INGRESS)
    if user_id:
        h["X-Remote-User-Id"] = user_id
    return h


async def _with(app, fn):
    app[USERS] = _Directory({"boss"})
    c = await _client(app)
    try:
        return await fn(c)
    finally:
        await c.close()


async def test_a_household_member_gets_the_owner_pages_but_not_setup():
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp)

        async def run(c):
            kid = _as("kid")
            assert (await c.get("/api/home", headers=kid)).status == 200
            assert (await c.get("/api/timeline", headers=kid)).status == 200
            assert (await c.get("/api/pets/overview", headers=kid)).status == 200
            for path in ("/api/settings", "/api/retention", "/api/capture",
                         "/api/devices/1/patcher", "/api/backup", "/api/events"):
                r = await c.get(path, headers=kid)
                assert r.status == 403, path
                assert (await r.json())["error"] == "admin_only"
            assert (await c.delete("/api/devices/1", headers=kid)).status == 403
            assert (await c.delete("/api/pets/1", headers=kid)).status == 403
        await _with(app, run)


async def test_an_admin_and_the_direct_port_keep_everything():
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp)

        async def run(c):
            assert (await c.get("/api/settings", headers=_as("boss"))).status == 200
            # No X-Ingress-Path: the documented unauthenticated debug port.
            assert (await c.get("/api/settings")).status == 200
        await _with(app, run)


async def test_ingress_without_a_known_user_fails_closed():
    """Home Assistant unreachable or no id: a guest, never an admin."""
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp)

        async def run(c):
            assert (await c.get("/api/settings", headers=_as())).status == 403
            assert (await c.get("/api/settings", headers=_as("stranger"))).status == 403
        await _with(app, run)
        app2, *_ = _panel(tmp)
        app2[USERS] = None  # not under Home Assistant at all, yet via Ingress
        c = await _client(app2)
        try:
            assert (await c.get("/api/settings", headers=_as("boss"))).status == 403
        finally:
            await c.close()


async def test_a_member_operates_through_entities_but_not_the_raw_escape_hatch():
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp)

        async def run(c):
            kid = _as("kid")
            raw = await c.post("/api/devices/1/command", headers=kid,
                               json={"suffix": "thing/service/x", "payload": {}})
            assert raw.status == 403
            ent = await c.post("/api/devices/1/command", headers=kid,
                               json={"entity": "no_such_entity", "value": "1"})
            assert ent.status == 400  # reached the handler, which refused the key
        await _with(app, run)


async def test_info_tells_a_member_only_what_the_page_needs():
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp)

        async def run(c):
            mine = await (await c.get("/api/info", headers=_as("kid"))).json()
            full = await (await c.get("/api/info", headers=_as("boss"))).json()
            assert mine["role"] == "user" and full["role"] == "admin"
            assert "settings" not in mine and "api_url" not in mine
            assert mine["asset_version"] == full["asset_version"]
            page = await (await c.get("/", headers=_as("kid"))).text()
            assert 'window.PANEL_ROLE = "user"' in page
        await _with(app, run)


def test_every_member_route_exists():
    """A typo in the allowlist would silently refuse a page to everyone."""
    with tempfile.TemporaryDirectory() as tmp:
        app, *_ = _panel(tmp)
        registered = {(r.method, r.resource.canonical) for r in app.router.routes()
                      if r.resource is not None}
        registered |= {("GET", c) for m, c in registered if m == "HEAD"}
        assert USER_ROUTES <= registered, USER_ROUTES - registered


def test_unmatched_and_head_requests():
    assert user_may("HEAD", "/api/home")
    assert user_may("GET", None)
    assert not user_may("POST", "/api/settings")


def test_admins_are_the_owner_and_the_admin_group():
    users = [
        {"id": "o", "is_owner": True, "group_ids": ["system-users"]},
        {"id": "a", "group_ids": ["system-admin"]},
        {"id": "u", "group_ids": ["system-users"]},
        {"bogus": 1},
    ]
    assert parse_users(users) == {"o": True, "a": True, "u": False}


async def test_the_directory_caches_and_survives_an_unreachable_home_assistant():
    calls = []

    class Dir(HAUserDirectory):
        async def _fetch(self):
            calls.append(1)
            if len(calls) > 1:
                raise OSError("down")
            return [{"id": "a", "group_ids": ["system-admin"]}]

    d = Dir("t", ttl=0, min_refetch=0, stale_ttl=600)
    assert await d.is_admin("a")
    assert await d.is_admin("a")  # refetch failed, the last list still holds
    assert not await d.is_admin("u")
    d._stale_ttl = -1
    assert not await d.is_admin("a")  # too old to trust: nobody is an admin


def test_a_member_live_feed_carries_no_payload():
    ev = {"kind": "event", "device_id": 1, "ts": 5, "summary": "x", "payload": {"a": 1}}
    assert _refresh_signal(ev) == {"kind": "event", "device_id": 1, "ts": 5}
