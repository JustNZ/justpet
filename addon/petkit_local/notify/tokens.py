"""The phones that asked to be told, and what about.

One entry per Expo push token: the categories it wants, the language it reads,
and the names the phone shows for each device (HA's own names, which the
add-on does not otherwise know). Persisted as atomic JSON next to
`devices.json`; a token is dropped when Expo reports it no longer reaches a
device, or when the app unregisters it.
"""
from __future__ import annotations

import logging
import re
import time
from typing import Any

from petkit_local.notify.rules import CATEGORIES
from petkit_local.utils.jsonio import atomic_write_json, read_json

log = logging.getLogger(__name__)

FILENAME = "push_tokens.json"

#: Expo's own spellings; anything else is not a push token and is refused.
TOKEN_RE = re.compile(r"^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{8,200}\]$")

#: Names the phone sent: an ident and a label, both bounded.
_IDENT_RE = re.compile(r"^petkit_(pet_)?\d{1,12}$")
MAX_NAMES = 200


def valid_token(token: Any) -> bool:
    return isinstance(token, str) and bool(TOKEN_RE.match(token))


def clean_categories(value: Any) -> list[str]:
    if not isinstance(value, list):
        return list(CATEGORIES)
    return [c for c in CATEGORIES if c in value]


def clean_names(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    out: dict[str, str] = {}
    for ident, name in list(value.items())[:MAX_NAMES]:
        if isinstance(ident, str) and _IDENT_RE.match(ident) and isinstance(name, str):
            name = name.strip()[:60]
            if name:
                out[ident] = name
    return out


class PushTokens:
    def __init__(self, data_dir: str) -> None:
        self._path = f"{data_dir}/{FILENAME}"
        raw = read_json(self._path, {})
        self._tokens: dict[str, dict[str, Any]] = {
            t: v for t, v in (raw.get("tokens") or {}).items()
            if valid_token(t) and isinstance(v, dict)
        } if isinstance(raw, dict) else {}

    def _save(self) -> None:
        try:
            atomic_write_json(self._path, {"tokens": self._tokens})
        except OSError:
            log.exception("Could not save push tokens")

    def register(self, token: str, *, lang: str, categories: list[str],
                 names: dict[str, str], user: str = "") -> dict[str, Any]:
        entry = self._tokens.get(token, {"added": time.time()})
        entry.update(lang=lang, categories=categories, names=names,
                     user=user, seen=time.time())
        self._tokens[token] = entry
        self._save()
        return entry

    def remove(self, token: str) -> bool:
        if self._tokens.pop(token, None) is None:
            return False
        self._save()
        return True

    def get(self, token: str) -> dict[str, Any] | None:
        return self._tokens.get(token)

    def for_category(self, category: str) -> list[tuple[str, dict[str, Any]]]:
        return [(t, v) for t, v in self._tokens.items()
                if category in (v.get("categories") or [])]

    def __len__(self) -> int:
        return len(self._tokens)
