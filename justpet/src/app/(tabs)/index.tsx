import { EmptyState, Skeleton } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DeviceCard } from '../../components/device-card';
import { PetStrip } from '../../components/pet-strip';
import { Screen, Section } from '../../components/screen';
import type { DeviceKind } from '../../ha/petkit';
import { useHA } from '../../ha/store';

function greetingKey(): string {
  const h = new Date().getHours();
  if (h < 11) return 'home.morning';
  if (h < 18) return 'home.day';
  return 'home.evening';
}

/** Litter boxes first: they are what an owner checks most. */
const ORDER: DeviceKind[] = ['litter', 'feeder', 'fountain', 'purifier', 'other'];

export default function Home() {
  const { t } = useTranslation();
  const { devices, loaded } = useHA();
  const pets = devices.filter((d) => d.kind === 'pet');
  const machines = devices
    .filter((d) => d.kind !== 'pet')
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));

  return (
    <Screen title={t(greetingKey())} subtitle={t('home.subtitle')}>
      {!loaded ? (
        <View className="gap-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </View>
      ) : devices.length === 0 ? (
        <EmptyState variant="card">
          <EmptyState.Header>
            <EmptyState.Title>{t('home.emptyTitle')}</EmptyState.Title>
            <EmptyState.Description>{t('home.emptyBody')}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      ) : (
        <>
          {pets.length ? (
            <Section title={t('home.pets')}>
              <PetStrip pets={pets} />
            </Section>
          ) : null}
          {machines.length ? (
            <Section title={t('home.devices')}>
              <View className="gap-3">
                {machines.map((d) => (
                  <DeviceCard key={d.id} device={d} />
                ))}
              </View>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
