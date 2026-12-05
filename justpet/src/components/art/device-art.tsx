/**
 * The live illustration for any PetKit device: picks the family's drawing and
 * feeds it the device's current state from Home Assistant.
 */
import { View } from 'react-native';
import { feederView, fountainView, isOnline, litterView } from '../../devices/view-models';
import type { PkDevice } from '../../ha/petkit';
import { useHA } from '../../ha/store';
import { DeviceIcon } from '../device-icon';
import { FeederArt } from './feeder-art';
import { FountainArt } from './fountain-art';
import { LitterArt } from './litter-art';

export function DeviceArt({ device, size = 220 }: { device: PkDevice; size?: number }) {
  const { states } = useHA();
  const offline = isOnline(device, states) === false;

  switch (device.kind) {
    case 'feeder': {
      const v = feederView(device, states);
      return (
        <FeederArt
          size={size}
          shape={v.shape}
          hoppers={v.hoppers}
          bowlPct={v.bowlPct}
          feeding={v.feeding}
          eating={v.eating}
          foodLow={v.foodLow}
          blocked={v.blocked}
          mealMissed={v.mealMissed}
          error={v.error !== null}
          offline={offline}
        />
      );
    }
    case 'litter': {
      const v = litterView(device, states);
      return (
        <LitterArt
          size={size}
          // A T5 whose sandPercent never left 0 is not measuring it (its weight
          // is real): an unknown level, not an empty drum.
          litterPct={v.litterPct === 0 && v.litterGrams ? null : v.litterPct}
          waiting={v.cleansAt !== null}
          mode={v.working ? v.status : null}
          spraying={v.spraying}
          occupied={v.occupied}
          wasteFull={v.wasteFull}
          binPresent={v.binPresent}
          error={v.error !== null}
          offline={offline}
        />
      );
    }
    case 'fountain': {
      const v = fountainView(device, states);
      return (
        <FountainArt
          size={size}
          waterPct={v.waterPct}
          running={v.running}
          drinking={v.drinking}
          waterLow={v.waterLow}
          fault={v.fault}
          careDue={v.careDue}
          offline={offline}
        />
      );
    }
    default:
      return (
        <View style={{ width: size, height: size }} className="items-center justify-center">
          <DeviceIcon kind={device.kind} size={size * 0.4} />
        </View>
      );
  }
}
