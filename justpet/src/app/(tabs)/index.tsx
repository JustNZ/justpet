import { router } from 'expo-router';
import { LucideChevronRight, LucideWrench } from 'lucide-react-native';
import { EmptyState, Skeleton, Text } from 'panelui-native';
import { useCSSVariable } from 'uniwind';
import { useCare } from '../../devices/maintenance';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { DeviceCard } from '../../components/device-card';
import { TodayCard } from '../../components/home/today-card';
import { PetStrip } from '../../components/pet-strip';
import { useAddon } from '../../addon/store';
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
  const { status: addonStatus } = useAddon();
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
          <CareBanner />
          {pets.length ? (
            <Section title={t('home.today')}>
              {addonStatus === 'ready' ? <TodayCard pets={pets} /> : <PetStrip pets={pets} />}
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

/** "2 things need attention" -> the Care tab; nothing when all is well. */
function CareBanner() {
  const { t } = useTranslation();
  const items = useCare().filter((i) => i.urgency !== 'ok');
  const [warn, danger] = useCSSVariable(['--color-warning', '--color-destructive']) as string[];
  if (!items.length) return null;
  const due = items.some((i) => i.urgency === 'due');
  const color = due ? danger : warn;
  return (
    <Pressable
      onPress={() => router.navigate('/care')}
      accessibilityRole="button"
      className="flex-row items-center gap-3 rounded-2xl border px-4 py-3"
      style={{ borderColor: `${color}66`, backgroundColor: `${color}1A` }}
    >
      <LucideWrench size={20} color={color} />
      <View className="flex-1">
        <Text weight="semibold">{t('care.attention', { n: items.length })}</Text>
        <Text size="sm" muted numberOfLines={1}>
          {items.slice(0, 3).map((i) => `${i.label} · ${i.device.name}`).join(', ')}
        </Text>
      </View>
      <LucideChevronRight size={18} color={color} />
    </Pressable>
  );
}
