/**
 * The device pictures the Live Activity shows: the app's own illustrations
 * (`components/art/`), rendered once to transparent PNGs in
 * `assets/widgets/`. The widget extension cannot read the app bundle, only
 * the shared App Group, so they are copied into `widgetsDirectory` on start
 * and the activity is handed their file URI.
 *
 * Regenerate the PNGs when an illustration changes, and bump VERSION so
 * phones replace the copies they already have.
 */
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import type { FeederShape } from '../devices/view-models';

const VERSION = 1;

const SOURCES = {
  litter: require('../../assets/widgets/litter.png'),
  'feeder-solo': require('../../assets/widgets/feeder-solo.png'),
  'feeder-infinity': require('../../assets/widgets/feeder-infinity.png'),
  'feeder-dual': require('../../assets/widgets/feeder-dual.png'),
} as const;

export type ArtImage = keyof typeof SOURCES;

export function artImageFor(kind: 'litter' | 'feeder', shape?: FeederShape): ArtImage {
  return kind === 'litter' ? 'litter' : `feeder-${shape ?? 'solo'}`;
}

function target(name: ArtImage): File | null {
  return widgetsDirectory ? new File(widgetsDirectory, `${name}-v${VERSION}.png`) : null;
}

/** The file URI the extension can read, once installed; null before. */
export function artImageUri(name: ArtImage): string | null {
  const file = target(name);
  return file?.exists ? file.uri : null;
}

let installing: Promise<void> | null = null;

/** Copies the pictures into the App Group, once per version. */
export function installArtImages(): Promise<void> {
  installing ??= (async () => {
    for (const name of Object.keys(SOURCES) as ArtImage[]) {
      const dest = target(name);
      if (!dest || dest.exists) continue;
      try {
        const asset = await Asset.fromModule(SOURCES[name]).downloadAsync();
        if (asset.localUri) await new File(asset.localUri).copy(dest, { overwrite: true });
      } catch {
        // Without the picture the activity shows its symbol instead.
      }
    }
  })();
  return installing;
}
