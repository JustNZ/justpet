# JustPet

An iOS app for petkit-local, built with Expo and [PanelUI](https://panelui.dev).

The app talks **only to Home Assistant**, never to the add-on directly. The user
signs in with their HA account, and the app reads what the add-on publishes over
MQTT discovery: devices with manufacturer `PetKit` and identifier `petkit_<id>`,
or `petkit_pet_<id>` for pets (see `src/ha/petkit.ts`). Every action is a normal
HA service call (`button.press`, `switch.turn_on`, …). HA's permissions apply,
and nothing goes past HA's login.

| | |
|---|---|
| Live state | WebSocket `subscribe_entities`, filtered to PetKit entities |
| Devices / keys | `config/device_registry/list` + `config/entity_registry/list`; the key is `unique_id` minus `petkit_<id>_` |
| Images | `entity_picture` of the camera and image entities (HA proxy, token in the URL) |
| Login | HA OAuth (IndieAuth) or a long-lived access token |

## Development

```sh
cd justpet
pnpm install
LANG=en_US.UTF-8 pnpm expo run:ios   # dev client in the simulator (first build takes a few minutes)
pnpm start                           # Metro for the dev client
pnpm typecheck
```

Expo Go works too, but only with **token login**. The
`justpet://` redirect for OAuth only exists in a real build.

## Login (OAuth) — set up once

HA follows IndieAuth: the `client_id` is a URL, and because the redirect
`justpet://auth-callback` is on a different host, HA fetches that URL and looks
for `<link rel="redirect_uri" …>` there.

1. Host `web-auth/index.html` publicly. Today it is the only file on the
   `gh-pages` branch of `JustNZ/justpet`, which Pages serves as
   `https://justnz.github.io/justpet/`. After editing it, copy it there:
   `git show HEAD:justpet/web-auth/index.html` → `index.html` on `gh-pages`.
2. Put that address in `app.json` under `extra.haClientId`, exactly as hosted
   (trailing slash included).
3. HA must be able to reach the page when someone signs in.

## On the iPhone

Same setup as JustUs: team `2Q7AYQF659`, bundle ID `app.justlab.justpet`,
EAS profiles in `eas.json`, `runtimeVersion` per fingerprint.

```sh
eas init                                   # once: creates the EAS project, writes extra.eas.projectId
eas build -p ios --profile development     # dev client on your own iPhone
eas build -p ios --profile production && eas submit -p ios   # TestFlight
```

## Conventions (as in JustUs)

- Routes in `src/app`, components in kebab-case under `src/components`.
- Every text goes through i18next (`src/lib/i18n/locales/{de,en}.json`); the
  language follows the device.
- UI only from PanelUI and the theme tokens (`useCSSVariable('--color-…')`),
  no hard-coded colours. Tabs are `NativeTabs` with SF Symbols.

## Not yet

- Timeline with clips and snapshots, and visit reassignment: that data is only
  in the add-on and is not exposed as HA entities. Next step: add-on panel API
  through HA Ingress, using the same login.
- Push notifications (APNs) for health signs.
