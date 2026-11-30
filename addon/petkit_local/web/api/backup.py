"""Backup and restore of what this add-on knows about your devices.

One JSON file: every WiFi device (identity, MQTT/API credentials and `config`
-- schedules, names, settings, grams-per-portion) and every BLE accessory
(including its pairing secret). Events, media and pets are NOT in it: they
live in the database and media folders, which Home Assistant's own add-on
backup already covers, and a file that tried to carry video would not be one
anybody downloads.

Restore is a MERGE, never a wipe, and it never touches the credentials of a
device that is already here: that device connected with the credentials we
hold now, and swapping them would lock it out of the broker. So:

* a device we already know gets the backup's ``config`` (its schedules, its
  name, its settings);
* a device we do not know is recreated whole, credentials included -- which
  is what makes restoring onto a fresh install work before the devices call in;
* a BLE accessory we do not know is added; a known one is left alone.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any

from aiohttp import web

from petkit_local.devices.base import Device
from petkit_local.devices.ble import BLEDevice
from petkit_local.utils.const import VERSION

log = logging.getLogger(__name__)

BACKUP_FORMAT = "petkit-local-backup"
BACKUP_VERSION = 1

#: Refuse anything larger -- a real backup is a few hundred KB at most, and
#: the panel port has no authentication of its own (see `_common`).
MAX_BACKUP_BYTES = 8 * 1024 * 1024


async def api_backup_download(request: web.Request) -> web.Response:
    """GET: the backup file, as an attachment."""
    reg = request.app["registry"]
    ble = request.app.get("ble_registry")
    body = {
        "format": BACKUP_FORMAT,
        "version": BACKUP_VERSION,
        "addon_version": VERSION,
        "created": int(time.time()),
        "devices": reg._serialize(),
        "ble_devices": ble._serialize() if ble is not None else {},
    }
    stamp = time.strftime("%Y%m%d-%H%M%S")
    return web.Response(
        text=json.dumps(body, indent=2, ensure_ascii=False),
        content_type="application/json",
        headers={"Content-Disposition":
                 f'attachment; filename="petkit-local-backup-{stamp}.json"'})


async def api_backup_restore(request: web.Request) -> web.Response:
    """POST the file's JSON: merge it in (see the module docstring)."""
    if (request.content_length or 0) > MAX_BACKUP_BYTES:
        return web.json_response({"error": "file too large"}, status=413)
    try:
        data = json.loads(await request.text())
    except (json.JSONDecodeError, UnicodeDecodeError):
        return web.json_response({"error": "not a JSON file"}, status=400)
    if not isinstance(data, dict) or data.get("format") != BACKUP_FORMAT:
        return web.json_response({"error": "not a petkit-local backup"}, status=400)
    if not isinstance(data.get("devices"), dict):
        return web.json_response({"error": "backup has no device list"}, status=400)

    result = restore_backup(request.app, data)
    publisher = request.app.get("ha_publisher")
    if publisher is not None:
        reg = request.app["registry"]
        for pid in result["updated"] + result["added"]:
            device = reg.get(pid)
            if device is not None:
                await publisher.publish_discovery(device)
    return web.json_response({"ok": True, **result})


def restore_backup(app: Any, data: dict) -> dict[str, list]:
    """Merge a parsed backup into the live registries; returns what changed."""
    reg = app["registry"]
    ble = app.get("ble_registry")
    updated: list[int] = []
    added: list[int] = []
    skipped: list[str] = []

    for key, entry in data["devices"].items():
        try:
            incoming = Device.from_dict(entry)
        except (AttributeError, KeyError, TypeError, ValueError) as e:
            skipped.append(f"{key}: {e}")
            continue
        if incoming.petkit_id <= 0 or not isinstance(incoming.config, dict):
            skipped.append(f"{key}: no valid id")
            continue
        current = reg.get(incoming.petkit_id)
        if current is not None:
            if current.device_type != incoming.device_type:
                skipped.append(f"{key}: is a {current.device_type} here, "
                               f"{incoming.device_type} in the backup")
                continue
            current.config = incoming.config
            # Schedules reach the device on its next fetch; ask for it now.
            if current.is_feeder:
                current.command_queue.append({"msgType": 1, "payload": {"feed_get": "1"},
                                              "timestamp": int(time.time())})
            updated.append(current.petkit_id)
        else:
            reg._devices[incoming.petkit_id] = incoming
            added.append(incoming.petkit_id)
    reg.save()

    ble_added: list[int] = []
    if ble is not None and isinstance(data.get("ble_devices"), dict):
        for key, entry in data["ble_devices"].items():
            try:
                dev = BLEDevice.from_dict(entry)
            except (AttributeError, KeyError, TypeError, ValueError) as e:
                skipped.append(f"ble {key}: {e}")
                continue
            if ble.get(dev.petkit_id) is None:
                ble._devices[dev.petkit_id] = dev
                ble_added.append(dev.petkit_id)
        if ble_added:
            ble.save()

    log.info("Backup restored: %d device(s) updated, %d added, %d BLE added, %d skipped",
             len(updated), len(added), len(ble_added), len(skipped))
    return {"updated": updated, "added": added, "ble_added": ble_added,
            "skipped": skipped}
