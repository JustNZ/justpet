import { router } from 'expo-router';
import { View } from 'react-native';
import { Badge, Item } from 'panelui-native';
import { useHA } from '../ha/store';
import type { PkDevice } from '../ha/petkit';
import { useTranslation } from 'react-i18next';
import { DeviceIcon } from './device-icon';

/**
 * Every entity of a device shares the add-on's one availability topic, so any
 * of them answers "is the device online" -- all `unavailable` means offline.
 */
export function useOnline(device: PkDevice): boolean | undefined {
  const { states } = useHA();
  const known = device.entities.map((e) => states[e.entityId]).filter(Boolean);
  if (known.length === 0) return undefined;
  return known.some((s) => s!.state !== 'unavailable');
}

export function DeviceRow({ device }: { device: PkDevice }) {
  const { t } = useTranslation();
  const online = useOnline(device);
  return (
    <Item
      onPress={() => router.push({ pathname: '/device/[id]', params: { id: device.id } })}
      accessibilityRole="button"
    >
      <Item.Media variant="icon">
        <DeviceIcon kind={device.kind} />
      </Item.Media>
      <Item.Content>
        <Item.Title>{device.name}</Item.Title>
        <Item.Description>
          {t(`kinds.${device.kind}`)} · {device.model}
        </Item.Description>
      </Item.Content>
      <Item.Actions>
        <View>
          {online === undefined ? null : online ? (
            <Badge variant="success">{t('common.online')}</Badge>
          ) : (
            <Badge variant="destructive">{t('common.offline')}</Badge>
          )}
        </View>
      </Item.Actions>
    </Item>
  );
}
