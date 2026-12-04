import { Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Card, EmptyState, Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DeviceIcon } from '../../components/device-icon';
import { EntitySections } from '../../components/entity-sections';
import { PET_FLAGS } from '../../components/pet-card';
import { Screen, Section } from '../../components/screen';
import type { PkDevice } from '../../ha/petkit';
import { useDevice, useHA } from '../../ha/store';
import { formatState } from '../../lib/format';

/** Pet sensors shown as tiles (`ha/entities/pet.py`); labels under `pet.tiles.<key>`. */
const TILES = [
  'visits_today',
  'visits_24h',
  'usual_visits',
  'weight_7d',
  'weight_change',
  'last_visit_weight',
  'last_visit_duration',
  'last_device_used',
] as const;

export default function PetScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pet = useDevice(id);
  if (!pet) {
    return (
      <Screen>
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('pet.notFound')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen>
      <Stack.Screen options={{ title: pet.name }} />
      <PetBody pet={pet} />
    </Screen>
  );
}

function PetBody({ pet }: { pet: PkDevice }) {
  const { t } = useTranslation();
  const { states } = useHA();
  const v = (key: string) => {
    const eid = pet.byKey[key];
    return eid ? states[eid] : undefined;
  };
  const flags = PET_FLAGS.filter((k) => v(k)?.state === 'on');
  const known = new Set<string>([...TILES, ...PET_FLAGS, 'last_visit']);
  const rest = { ...pet, entities: pet.entities.filter((e) => !known.has(e.key)) };

  return (
    <>
      <View className="items-center gap-2 py-4">
        <View className="h-20 w-20 items-center justify-center rounded-full bg-secondary">
          <DeviceIcon kind="pet" size={40} />
        </View>
        <Text size="2xl" weight="bold">
          {pet.name}
        </Text>
        <Text muted>{t('pet.lastVisit', { when: formatState(v('last_visit')) })}</Text>
      </View>

      {flags.map((k) => (
        <Alert key={k} variant="warning">
          <Alert.Content>
            <Alert.Title>{t(`pet.flags.${k}`)}</Alert.Title>
            <Alert.Description>{t('pet.flagBody', { name: pet.name })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ))}

      <Section title={t('pet.overview')}>
        <View className="flex-row flex-wrap gap-3">
          {TILES.filter((k) => pet.byKey[k]).map((k) => (
            <Card key={k} className="min-w-[46%] flex-1 gap-1 p-4">
              <Text size="xs" muted>
                {t(`pet.tiles.${k}`)}
              </Text>
              <Text size="lg" weight="semibold">
                {formatState(v(k))}
              </Text>
            </Card>
          ))}
        </View>
      </Section>

      {rest.entities.length ? <EntitySections device={rest} /> : null}
    </>
  );
}
