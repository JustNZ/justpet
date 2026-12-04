"""The JustPet app's push registration: `/api/push/*`.

Open to every household member (`web/roles.py::USER_ROUTES`): being told the
water is low is the same right as seeing that it is. The token travels in the
body, never the URL, so it stays out of request logs.
"""
from __future__ import annotations

from typing import Any

from aiohttp import web

from petkit_local.notify import messages
from petkit_local.notify.tokens import clean_categories, clean_names, valid_token
from petkit_local.web.api._common import _json_body
from petkit_local.web.appkeys import NOTIFIER
from petkit_local.web.roles import USER_ID_HEADER


def _notifier(request: web.Request) -> Any:
    notifier = request.app.get(NOTIFIER)
    if notifier is None:
        raise web.HTTPServiceUnavailable(
            text='{"error": "notifications unavailable"}', content_type="application/json")
    return notifier


async def _token(request: web.Request) -> tuple[dict[str, Any], str]:
    body = await _json_body(request)
    token = body.get("token")
    if not valid_token(token):
        raise web.HTTPBadRequest(text='{"error": "bad token"}', content_type="application/json")
    return body, token


def _view(entry: dict[str, Any] | None) -> dict[str, Any]:
    if entry is None:
        return {"registered": False, "categories": []}
    return {"registered": True, "categories": entry.get("categories", []),
            "lang": entry.get("lang", "en")}


async def api_push_register(request: web.Request) -> web.Response:
    """POST `{token, lang, categories, names}`: register or update a phone."""
    notifier = _notifier(request)
    body, token = await _token(request)
    entry = notifier.tokens.register(
        token,
        lang=messages.lang_of(body.get("lang")),
        categories=clean_categories(body.get("categories")),
        names=clean_names(body.get("names")),
        user=request.headers.get(USER_ID_HEADER, "")[:64],
    )
    return web.json_response(_view(entry))


async def api_push_unregister(request: web.Request) -> web.Response:
    """POST `{token}`: stop sending to this phone."""
    notifier = _notifier(request)
    _, token = await _token(request)
    notifier.tokens.remove(token)
    return web.json_response(_view(None))


async def api_push_status(request: web.Request) -> web.Response:
    """POST `{token}`: what this phone is registered for."""
    notifier = _notifier(request)
    _, token = await _token(request)
    return web.json_response(_view(notifier.tokens.get(token)))


async def api_push_test(request: web.Request) -> web.Response:
    """POST `{token}`: send this phone a test push now."""
    notifier = _notifier(request)
    _, token = await _token(request)
    result = await notifier.send_test(token)
    return web.json_response({"sent": result.sent, "error": result.error},
                             status=200 if result.sent else 502)


async def api_push_alerts(request: web.Request) -> web.Response:
    """GET: the alerts that are on right now, newest first."""
    return web.json_response({"alerts": _notifier(request).active()})
