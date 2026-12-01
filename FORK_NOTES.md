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

## Packaging

The fork's add-on version is `2.1.10`, published as
`ghcr.io/justnz/petkit-local:2.1.10` by the existing multi-architecture release
workflow. Its repository URL is `https://github.com/JustNZ/petkit-local`.
Only install after the release build has succeeded and the image is publicly
pullable. No running Home Assistant installation is changed by publishing it.

Home Assistant treats this fork as a separate add-on with separate `/data`.
Back up the original add-on's data/options before migrating, and stop the
original before starting the fork: both use the same device-facing ports.
Installing this repository does not automatically migrate device secrets,
schedules or history. Keep the original installed for rollback.

## Notification blueprint

Import in Home Assistant (Settings → Automations → Blueprints → Import):
`https://github.com/JustNZ/petkit-local/blob/main/blueprints/automation/petkit_local/meal_missed_notify.yaml`
