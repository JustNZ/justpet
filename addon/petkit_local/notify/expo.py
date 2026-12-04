"""Handing a push to Expo, which passes it on to Apple.

The one place this add-on talks to Expo, and only when there is something to
say -- an alert that just came on, or the app's own "send a test". Nothing
here runs on a timer of its own. Never raises: a push that cannot be delivered
is logged and dropped, and a token Expo calls `DeviceNotRegistered` (the app
was deleted, or notifications were turned off for good) is reported back so
the caller forgets it.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

import aiohttp

log = logging.getLogger(__name__)

PUSH_URL = "https://exp.host/--/api/v2/push/send"
#: Expo accepts at most 100 messages per request.
CHUNK = 100
TIMEOUT = aiohttp.ClientTimeout(total=20)


@dataclass
class Result:
    sent: int = 0
    #: Tokens Expo says no longer reach a phone.
    gone: list[str] = field(default_factory=list)
    error: str | None = None


async def send(messages: list[dict[str, Any]]) -> Result:
    """POST `messages` (Expo's message objects, each with `to`) to Expo."""
    result = Result()
    if not messages:
        return result
    try:
        async with aiohttp.ClientSession(timeout=TIMEOUT) as session:
            for i in range(0, len(messages), CHUNK):
                chunk = messages[i:i + CHUNK]
                async with session.post(PUSH_URL, json=chunk, headers={
                    "Accept": "application/json",
                    "Accept-Encoding": "gzip, deflate",
                }) as resp:
                    body = await resp.json(content_type=None)
                if resp.status >= 400 or not isinstance(body, dict):
                    result.error = f"HTTP {resp.status}"
                    log.warning("Expo push refused (%s): %s", resp.status, str(body)[:300])
                    continue
                tickets = body.get("data") or []
                # Expo answers one ticket per message, in order; a short list is
                # a partial answer, not a reason to fail the rest.
                for msg, ticket in zip(chunk, tickets, strict=False):
                    if not isinstance(ticket, dict):
                        continue
                    if ticket.get("status") == "ok":
                        result.sent += 1
                        continue
                    err = (ticket.get("details") or {}).get("error") or ticket.get("message")
                    if err == "DeviceNotRegistered":
                        result.gone.append(msg["to"])
                    else:
                        result.error = str(err)
                        log.warning("Expo push for %s… failed: %s", msg["to"][:24], err)
    except Exception as exc:  # noqa: BLE001 - a push must never take anything down
        result.error = str(exc) or type(exc).__name__
        log.warning("Expo push failed: %s", result.error)
    return result
