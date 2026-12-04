import { Card, EmptyState, Item, Skeleton } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DeviceRow } from '../../components/device-row';
import { PetCard } from '../../components/pet-card';
import { Screen, Section } from '../../components/screen';
import { useHA } from '../../ha/store';

function greetingKey(): string {
  const h = new Date().getHours();
  if (h < 11) return 'home.morning';
  if (h < 18) return 'home.day';
  return 'home.evening';
}

export default function Home() {
  const { t } = useTranslation();
  const { devices, loaded } = useHA();
  const pets = devices.filter((d) => d.kind === 'pet');
  const machines = devices.filter((d) => d.kind !== 'pet');

  return (
    <Screen title={t(greetingKey())} subtitle={t('home.subtitle')}>
      {!loaded ? (
        <View className="gap-3">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-36 rounded-2xl" />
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
              {pets.map((p) => (
                <PetCard key={p.id} pet={p} />
              ))}
            </Section>
          ) : null}
          {machines.length ? (
            <Section title={t('home.devices')}>
              <Card>
                <Item.Group>
                  {machines.map((d, i) => (
                    <View key={d.id}>
                      {i > 0 ? <Item.Separator /> : null}
                      <DeviceRow device={d} />
                    </View>
                  ))}
                </Item.Group>
              </Card>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
