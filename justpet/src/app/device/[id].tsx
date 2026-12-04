import { Stack, useLocalSearchParams } from 'expo-router';
import { Badge, EmptyState, Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DeviceIcon } from '../../components/device-icon';
import { useOnline } from '../../components/device-row';
import { EntitySections } from '../../components/entity-sections';
import { Screen } from '../../components/screen';
import type { PkDevice } from '../../ha/petkit';
import { useDevice } from '../../ha/store';

export default function DeviceScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const device = useDevice(id);

  if (!device) {
    return (
      <Screen>
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('device.notFound')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen>
      <Stack.Screen options={{ title: device.name }} />
      <Header device={device} />
      <EntitySections device={device} />
    </Screen>
  );
}

function Header({ device }: { device: PkDevice }) {
  const { t } = useTranslation();
  const online = useOnline(device);
  return (
    <View className="flex-row items-center gap-4 py-2">
      <View className="h-14 w-14 items-center justify-center rounded-2xl bg-secondary">
        <DeviceIcon kind={device.kind} size={28} />
      </View>
      <View className="flex-1 gap-1">
        <Text size="xl" weight="bold">
          {device.name}
        </Text>
        <View className="flex-row items-center gap-2">
          <Text size="sm" muted>
            {t(`kinds.${device.kind}`)} · {device.model}
          </Text>
          {online === false ? <Badge variant="destructive">{t('common.offline')}</Badge> : null}
        </View>
      </View>
    </View>
  );
}
