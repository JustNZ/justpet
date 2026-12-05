/**
 * A device on Home, two to a row: its live illustration, the short name (the
 * kind word is what the picture already says), its status in a line or two,
 * and the one action an owner reaches for. Everything else -- figures,
 * controls, history -- is a tap away on the device page.
 */
import { router } from 'expo-router';
import { Card, Text } from 'panelui-native';
import { Pressable, View } from 'react-native';
import { useSummary } from '../devices/summary';
import type { PkDevice } from '../ha/petkit';
import { useAction } from '../hooks/use-action';
import { shortName } from '../lib/names';
import { ActionButton } from './action-button';
import { DeviceArt } from './art/device-art';
import { TONE_TEXT } from './stat-tiles';

export function DeviceTile({ device }: { device: PkDevice }) {
  const s = useSummary(device);
  const { busy, done, run } = useAction();
  const name = shortName(device);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/device/[id]', params: { id: device.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${device.name}, ${s.headline}`}
      className="flex-1"
    >
      <Card className="flex-1 items-center gap-1 px-3 pb-3 pt-2">
        <DeviceArt device={device} size={112} />
        <Text weight="semibold" className="text-center" numberOfLines={2}>
          {name}
        </Text>
        <Text size="xs" className={`text-center ${TONE_TEXT[s.tone]}`} numberOfLines={2}>
          {s.headline}
        </Text>
        <View className="flex-1" />
        {s.primary ? (
          <ActionButton
            action={s.primary}
            busy={busy}
            done={done}
            onRun={run}
            stretch
            size="sm"
            className="mt-2 rounded-full"
            disabled={s.online === false}
          />
        ) : null}
      </Card>
    </Pressable>
  );
}

/** Tiles two to a row; an odd last one keeps its half width. */
export function DeviceGrid({ devices }: { devices: PkDevice[] }) {
  const rows: PkDevice[][] = [];
  for (let i = 0; i < devices.length; i += 2) rows.push(devices.slice(i, i + 2));
  return (
    <View className="gap-3">
      {rows.map((row) => (
        <View key={row[0].id} className="flex-row gap-3">
          {row.map((d) => (
            <DeviceTile key={d.id} device={d} />
          ))}
          {row.length === 1 ? <View className="flex-1" /> : null}
        </View>
      ))}
    </View>
  );
}
