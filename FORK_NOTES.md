# Single-hopper feeding schedule experiment

Branch: `fix/single-hopper-feeding-schedules`

This fork converts the editor's stored portion counts to device-specific wire
amounts in `dev_feed_get` and live `property.set` schedule updates. Recurring
and deferred meals use the same conversion. Saved data is not rescaled.

| Model | Wire amount for one portion | Evidence |
|---|---|---|
| D4H | `a: 10` | Real cloud capture and hardware report in [upstream #36](https://github.com/alex-so-3/petkit-local/issues/36) |
| D3 / D4 | `a: 10` | **Experimental inference**, awaiting hardware verification; the old `a1/a2` payload was fetched but did not feed on the owner's devices |
| D4SH | `a1: 1`, `a2: 0` | Existing dual-hopper encoding, unchanged |

Tests verify serialization, HTTP retrieval, panel and HA text updates, deferred
feeds, and that repeated retrieval does not multiply stored quantities. Passing
tests do not establish that D3/D4 firmware accepts the inferred encoding.

## Hardware check

Use one feeder, one portion, with a meal at least ten minutes in the future.
Save it, then confirm its `dev_feed_get` response contains `a: 10` in `it`,
`itemJsonString` and `latest`, with no `a1`/`a2`. Check physical dispensing and
the feed-completion report. Remove the temporary daily meal after the test.
If the amount or behavior is wrong, revert this branch rather than increasing
the requested quantity to compensate.

## Release 2.10.0

Push notifications for the JustPet app (`notify/`). `rules.py` reads the same
documents the HA entities read (`HAPublisher.state_document`, a pet's
`pet_alert_state`, a BLE accessory's state) by `EntityDef.value_path`: every
`problem` binary sensor, the `error` sensor, the consumable countdowns at zero,
and a device offline for 10 minutes. `watch.py` is edge-triggered on
`notify_state.json` with a six-hour cooldown per alert; the first pass only
records. Tokens live in `push_tokens.json` (`/api/push/*`, open to household
members); delivery is Expo's push API, which drops tokens it reports
`DeviceNotRegistered`.

## Release 2.9.0

The T5's waste analysis (`clean_over`: `ph`, `urine_bolus`, `soft_stools`,
`hard_stools`, `detection_info`, read from the format string in `/app/bin/ctrl`
and first captured live 2026-12-04) is decoded in `events/litter_analysis.py`,
carried on every visit and turned into per-pet sensors and a `soft_stool` sign
(own-baseline rule, `events/pet_health.py`); pH is kept but not trusted on clay
litter. Pets get an avatar apart from their faces (`{data_dir}/avatars`,
`/api/pets/{id}/avatar`). Fountains get a cleaning countdown the add-on keeps in
the accessory's config (`devices/ble/care.py`). New for the JustPet app:
`/api/pets/{id}/history`, `/api/devices/{id}/live/...` (one device's go2rtc HLS,
nothing else of go2rtc) and `today` in `feed-stats`. The app itself lives in
`justpet/` and reaches the add-on only through HA Ingress.

## Release 2.8.1

The CTW3's drinking log (BLE cmd 251, 6-byte records: big-endian UTC epoch +
seconds) is decoded, deduplicated by start time across relaying parents and
summarised per local day (`devices/ble/ctw3.py::apply_ctw3_drinks`). Also
exposed: both induction switches of the settings block, and status bytes 26-29
as the pet sensor's baseline/level (little-endian, inferred). Battery work time
steps by 1 s. A log-only frame does not end the relay session.

## Release 2.8.0

The panel is open to every Home Assistant user (`panel_admin: false`) with two
roles decided server-side (`web/roles.py`): admins keep everything, other users
get an allowlist of owner pages, entity commands, schedules and pets.
Admin status comes from HA's `config/auth/list` (`homeassistant_api`) for the
Supervisor-set `X-Remote-User-Id`; unresolvable Ingress users fail closed.
Home leads with the household's pets, feeder cards show today's meals and the
D4's own next meal, a litter level that never left 0 is hidden
(`consumables.litter_level_known`), and owner-page controls are translated.

## Release 2.7.0

D3/D4 read against their own firmware (D4 1.267, D3 1.462, fetched from
PetKit's `dev_ota_check`). New state: adapter and battery voltage, on-battery,
battery present, the D4 scheduler's own next meal (`cntd`) and plan flag, and
on the D3 charging, pet-at-bowl and outlet-blocked. Named `err{}` bits for
both. New settings the firmwares parse: volume, sound, and on the D3 system
sound, do-not-disturb and the bowl-full skip (`surplusControl` 0/1 plus
`surplus` in grams). `call_pet` for both; the D4's food-added is its own
`added` service. Controls neither firmware parses are excluded per model and
retracted from HA. The tables are in `codes.py` after
`STATE_REPORT_LOCAL_CLOCK`.

## Release 2.6.1

D3/D4 scheduled meals. The `dev_state_report` reply's `time` is now the
device's local time with its `+HHMM` offset for the ESP32 feeders
(`codes.STATE_REPORT_LOCAL_CLOCK`), as PetKit's cloud sends it. D4 firmware
1.267 sets its RTC and zone from that string, and a meal fires only when its
id's minute equals the device's own minute of the day, so the old UTC `+0000`
reply left the feeders an hour behind and nothing fired. Every other device
keeps UTC.

## Release 2.6.0

Per-cat health and correction. Every visit count (box page, Pets page, health
signs, a pet's HA sensors) now reads one list, `events/visits.py`, built from
the Timeline's visit cards. Owners can reassign any visit or sighting
(`events.pet_manual`, outranks every automatic pass). Health signs compare a
cat with her own past only (`events/pet_health.py`) and are published to HA
with long-term statistics. A face match below `MIN_MATCH_SCORE` (20) is "not
recognised". Pets get a daily overview with their feeders (auto-matched by
name). Event retention never prunes below 31 days.

## Release 2.5.0

Litter boxes get a per-cat activity overview built from the recorded visit
sessions (`/api/devices/{id}/litter-stats`, local-midnight days): visits,
average duration, latest/average weight and its trend over 7 or 30 days. Pet
cards and the Home litter card show the same per cat. Dark mode moves from navy
to a neutral graphite with a sage accent, and remaining technical wording on the
owner pages (seconds, firmware consumable names, Debug info) is replaced.

## Release 2.4.0

The owner-facing pages use a product-first app layout: original SVG device
illustrations, large action buttons, daily activity summaries and collapsible
settings/schedule editors. Technical panels remain available under Advanced
and More. Existing editors are moved rather than duplicated, preserving their
command handlers, confirmation prompts and in-progress edits.

## Release 2.3.0

The Home page uses an Origami-inspired light/dark design and locally hosted
Montserrat. Device cards open bookmarkable detail pages for WiFi devices and
BLE accessories. Food Low is interpreted per model: D3 `food=2` and D4
`food=1` mean sufficient food, confirmed against the owner's full hoppers.
Raw telemetry and existing Home Assistant entity identities are preserved.

## Packaging

The fork's add-on version is `2.8.1`, published as
`ghcr.io/justnz/petkit-local:2.8.1` by the existing multi-architecture release
workflow. Its repository URL is `https://github.com/JustNZ/petkit-local`.
Only install after the release build has succeeded and the image is publicly
pullable. No running Home Assistant installation is changed by publishing it.

Home Assistant treats this fork as a separate add-on with separate `/data`.
Back up the original add-on's data/options before migrating, and stop the
original before starting the fork: both use the same device-facing ports.
Installing this repository does not automatically migrate device secrets,
schedules or history. Keep the original installed for rollback.

## Notification blueprints

Import in Home Assistant (Settings → Automations → Blueprints → Import), then
create an automation from each. All three push to the HA companion app.

- **Problems** – a device fault ("Error" sensors) or a problem binary sensor
  (waste bin/tray full, water or liquid lack, replace filter, food low), with an
  optional "resolved" message. Waits a configurable number of minutes first.
  `https://github.com/JustNZ/petkit-local/blob/main/blueprints/automation/petkit_local/problem_notify.yaml`
- **Consumables** – one daily message listing every "Days Left" sensor at or
  below a threshold (N50, N60, desiccant, filter), optionally the litter level.
  `https://github.com/JustNZ/petkit-local/blob/main/blueprints/automation/petkit_local/consumables_notify.yaml`
- **Missed meal** – a feeder's scheduled meal did not run, and low food.
  `https://github.com/JustNZ/petkit-local/blob/main/blueprints/automation/petkit_local/meal_missed_notify.yaml`

The problem blueprint ignores changes from or to `unavailable`, so a restart
of the add-on or of Home Assistant does not notify, nor re-notify a problem
that was already there.
