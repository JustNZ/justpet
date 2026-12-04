/**
 * A device on Home, PetKit-style: name and live status on the left, the live
 * illustration on the right, key figures underneath, and the main action one
 * tap away without opening the device.
 */
import { router } from 'expo-router';
import { Button, Card, Text } from 'panelui-native';
import { Pressable, View } from 'react-native';
import { useSummary } from '../devices/summary';
import type { PkDevice } from '../ha/petkit';
import { useAction } from '../hooks/use-action';
import { DeviceArt } from './art/device-art';
import { StatTiles, TONE_TEXT } from './stat-tiles';

export function DeviceCard({ device }: { device: PkDevice }) {
  const s = useSummary(device);
  const { busy, run } = useAction();

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/device/[id]', params: { id: device.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${device.name}, ${s.headline}`}
    >
      <Card className="overflow-hidden">
        <View className="flex-row items-center">
          <View className="flex-1 gap-1 py-4 pl-4">
            <Text size="lg" weight="semibold" numberOfLines={1}>
              {device.name}
            </Text>
            <Text size="sm" className={TONE_TEXT[s.tone]} numberOfLines={2}>
              {s.headline}
            </Text>
            {s.primary ? (
              <View className="pt-3">
                <Button
                  size="sm"
                  className="self-start rounded-full px-5"
                  loading={busy === s.primary.key}
                  onPress={() => s.primary && run(s.primary)}
                >
                  {s.primary.label}
                </Button>
              </View>
            ) : null}
          </View>
          <View className="pr-2">
            <DeviceArt device={device} size={132} />
          </View>
        </View>
        {s.stats.some((x) => x.value !== '–') ? (
          <View className="border-t border-border px-4 py-3">
            <StatTiles stats={s.stats} compact />
          </View>
        ) : null}
      </Card>
    </Pressable>
  );
}
