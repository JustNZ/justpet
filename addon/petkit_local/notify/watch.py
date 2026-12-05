"""Tells the phones when something comes on that an owner has to act on.

Every `INTERVAL` seconds it reads each device's, each BLE accessory's and
(less often) each cat's state through `notify/rules.py`, and pushes an alert
the moment it turns ON -- never again while it stays on, and not again for
`COOLDOWN` after it was last sent, so a sensor flickering around its threshold
costs one message, not one an hour. When it clears, it is forgotten and may
come back.

Edge-triggered on persisted state (`notify_state.json`), so a restart sends
nothing for what was already on before it. The very first pass after the
feature is installed only records what is on: an owner who turns
notifications on wants to hear about what happens next, not about a filter
that has been due for a month.

Local only. It reads the registries and the event store, and talks to Expo
only to deliver a push that is due -- never to PetKit.
"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Awaitable, Callable

from petkit_local.devices.ble.care import apply_fountain_care
from petkit_local.events import pet_health
from petkit_local.ha.categories import get_entities_for_device
from petkit_local.ha.entities.ble import get_ble_entities
from petkit_local.ha.entities.pet import PET_SENSORS
from petkit_local.ha.publisher import pet_alert_state
from petkit_local.notify import expo, messages
from petkit_local.notify.rules import OFFLINE, Alert, Reading, category_of, evaluate
from petkit_local.notify.tokens import PushTokens
from petkit_local.utils.const import device_display_name
from petkit_local.utils.jsonio import atomic_write_json, read_json

log = logging.getLogger(__name__)

STATE_FILE = "notify_state.json"
INTERVAL = 30.0
#: Pet health reads four weeks of visits from the database; its signs move
#: with whole visits and hours, so every five minutes is plenty.
PET_INTERVAL = 300.0
#: Devices reconnect after an add-on restart; give them this long first.
START_DELAY = 90.0
#: How long the watchdog must have had a device offline before it is news
#: (`messages` says "more than 10 minutes").
OFFLINE_HOLD = 600.0
#: The least time between two pushes for one alert.
COOLDOWN = 6 * 3600.0

Sender = Callable[[list[dict[str, Any]]], Awaitable[expo.Result]]


def _device_ident(petkit_id: int) -> str:
    return f"petkit_{petkit_id}"


def _pet_ident(pet_id: int) -> str:
    return f"petkit_pet_{pet_id}"


class Notifier:
    def __init__(self, *, data_dir: str, registry: Any, ble_registry: Any = None,
                 pet_registry: Any = None, event_store: Any = None,
                 state_document: Callable[[Any], dict[str, Any]] | None = None,
                 tokens: PushTokens | None = None, sender: Sender = expo.send,
                 clock: Callable[[], float] = time.time) -> None:
        self._path = f"{data_dir}/{STATE_FILE}"
        self._registry = registry
        self._ble_registry = ble_registry
        self._pet_registry = pet_registry
        self._store = event_store
        self._doc = state_document
        self.tokens = tokens if tokens is not None else PushTokens(data_dir)
        self._send = sender
        self._clock = clock
        raw = read_json(self._path, None)
        self._seeded = isinstance(raw, dict)
        raw = raw if isinstance(raw, dict) else {}
        self._active: dict[str, float] = dict(raw.get("active") or {})
        self._sent: dict[str, float] = dict(raw.get("sent") or {})
        #: What each alert was about, for the panel and the app's list.
        self._alerts: dict[str, Alert] = {}
        #: Default names, refreshed each pass: ident -> name.
        self._names: dict[str, str] = {}
        self._offline_since: dict[int, float] = {}
        self._pets_at = 0.0

    # --- reading ---------------------------------------------------------

    def _devices(self, now: float) -> list[tuple[str, Reading]]:
        out = []
        if self._doc is None:
            return out
        for device in self._registry.all():
            ident = _device_ident(device.petkit_id)
            self._names[ident] = (getattr(device, "label", "")
                                  or device_display_name(device.device_type)
                                  or device.device_type.upper())
            try:
                reading = evaluate(ident, get_entities_for_device(device),
                                   self._doc(device))
            except Exception:  # noqa: BLE001 - one odd device must not silence the rest
                log.exception("Notify: could not read device %s", device.petkit_id)
                continue
            # Offline is judged here, not in rules: it is the watchdog's verdict
            # plus a hold, and the hold needs a clock.
            if device.online:
                self._offline_since.pop(device.petkit_id, None)
                offline = False
            else:
                since = self._offline_since.setdefault(device.petkit_id, now)
                offline = now - since >= OFFLINE_HOLD
            on = reading.on + ((Alert(ident, OFFLINE, category_of(OFFLINE)),) if offline else ())
            out.append((ident, Reading(on, reading.known | {OFFLINE})))
        return out

    def _accessories(self) -> list[tuple[str, Reading]]:
        out = []
        if self._ble_registry is None:
            return out
        for ble in self._ble_registry.all():
            ident = _device_ident(ble.petkit_id)
            self._names[ident] = device_display_name(ble.ble_type) or ble.ble_type.upper()
            try:
                apply_fountain_care(ble)
                out.append((ident, evaluate(ident, get_ble_entities(ble.ble_type),
                                            ble.state or {})))
            except Exception:  # noqa: BLE001
                log.exception("Notify: could not read accessory %s", ble.petkit_id)
        return out

    async def _pets(self, now: float) -> list[tuple[str, Reading]]:
        if self._pet_registry is None or self._store is None:
            return []
        pets = await self._pet_registry.all()
        ids = [p["id"] for p in pets]
        if not ids:
            return []
        health = await pet_health.household(self._store, ids, now)
        out = []
        for pet in pets:
            ident = _pet_ident(pet["id"])
            self._names[ident] = str(pet.get("name") or "")
            h = health.get(pet["id"])
            if h is None:
                continue
            out.append((ident, evaluate(ident, PET_SENSORS, {"state": pet_alert_state(h)})))
        return out

    # --- deciding --------------------------------------------------------

    async def tick(self) -> list[Alert]:
        """One pass. Returns the alerts that were pushed."""
        now = self._clock()
        readings = self._devices(now) + self._accessories()
        if now - self._pets_at >= PET_INTERVAL:
            try:
                readings += await self._pets(now)
                self._pets_at = now
            except Exception:  # noqa: BLE001
                log.exception("Notify: pet health pass failed")

        fresh: list[Alert] = []
        changed = False
        for ident, reading in readings:
            on = {a.key: a for a in reading.on}
            for key in [k for k in self._active if k.startswith(f"{ident}:")]:
                rule = key[len(ident) + 1:]
                if rule in reading.known and key not in on:
                    del self._active[key]
                    self._alerts.pop(key, None)
                    changed = True
            for key, alert in on.items():
                self._alerts[key] = alert
                if key in self._active:
                    continue
                self._active[key] = now
                changed = True
                if self._seeded and now - self._sent.get(key, 0.0) >= COOLDOWN:
                    fresh.append(alert)

        if not self._seeded:
            self._seeded = True
            changed = True
        if fresh:
            await self._push(fresh)
            for alert in fresh:
                self._sent[alert.key] = now
        # Forget cooldowns long past, so the file does not grow forever.
        for key in [k for k, t in self._sent.items() if now - t > 7 * 86400]:
            del self._sent[key]
        if changed or fresh:
            self._save()
        return fresh

    def _save(self) -> None:
        try:
            atomic_write_json(self._path, {"active": self._active, "sent": self._sent})
        except OSError:
            log.exception("Could not save notification state")

    # --- sending ---------------------------------------------------------

    def _message(self, token: str, entry: dict[str, Any], alert: Alert) -> dict[str, Any]:
        names = entry.get("names") or {}
        title = names.get(alert.ident) or self._names.get(alert.ident) or "JustPet Home"
        return {
            "to": token,
            "title": title,
            "body": messages.body(alert, entry.get("lang", "en")),
            "sound": "default",
            "priority": "high",
            "data": {"ident": alert.ident, "rule": alert.rule, "category": alert.category},
        }

    async def _push(self, alerts: list[Alert]) -> None:
        batch = [self._message(token, entry, alert)
                 for alert in alerts
                 for token, entry in self.tokens.for_category(alert.category)]
        if not batch:
            return
        log.info("Notify: %d push(es) for %s", len(batch),
                 ", ".join(a.key for a in alerts))
        result = await self._send(batch)
        for token in result.gone:
            log.info("Notify: dropping a push token Expo no longer delivers to")
            self.tokens.remove(token)

    async def send_test(self, token: str) -> expo.Result:
        entry = self.tokens.get(token) or {}
        result = await self._send([{
            "to": token,
            "title": "JustPet Home",
            "body": messages.test_body(entry.get("lang", "en")),
            "sound": "default",
            "data": {"test": True},
        }])
        for gone in result.gone:
            self.tokens.remove(gone)
        return result

    def active(self) -> list[dict[str, Any]]:
        """What is on now, newest first."""
        out = []
        for key, since in sorted(self._active.items(), key=lambda kv: -kv[1]):
            alert = self._alerts.get(key)
            if alert is None:
                continue
            out.append({"ident": alert.ident, "rule": alert.rule,
                        "category": alert.category, "detail": alert.detail,
                        "since": since})
        return out

    async def run(self) -> None:
        await asyncio.sleep(START_DELAY)
        while True:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001 - one bad pass must not end the loop
                log.exception("Notify pass failed")
            await asyncio.sleep(INTERVAL)
