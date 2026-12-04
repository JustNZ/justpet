/**
 * A cat at a glance, from the sensors the add-on publishes on its pet device
 * (`ha/entities/pet.py`). The three problem flags are its own comparison of
 * the cat with her own past -- the app shows them, it never re-derives them.
 */
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Badge, Card, Text } from 'panelui-native';
import { LucideChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { useCSSVariable } from 'uniwind';
import { useHA } from '../ha/store';
import type { PkDevice } from '../ha/petkit';
import { formatState } from '../lib/format';
import { DeviceIcon } from './device-icon';

/** Problem flags on a pet device; labels under `pet.flags.<key>`. */
export const PET_FLAGS = ['weight_loss', 'no_visit', 'frequent_visits', 'soft_stool'] as const;

export function PetCard({ pet }: { pet: PkDevice }) {
  const { t } = useTranslation();
  const { states } = useHA();
  const muted = useCSSVariable('--color-muted-foreground') as string | undefined;
  const v = (key: string) => {
    const id = pet.byKey[key];
    return id ? states[id] : undefined;
  };
  const flags = PET_FLAGS.filter((k) => v(k)?.state === 'on');

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/pet/[id]', params: { id: pet.id } })}
      accessibilityRole="button"
      accessibilityLabel={pet.name}
    >
      <Card>
        <View className="flex-row items-center gap-3 p-4 pb-2">
          <View className="h-11 w-11 items-center justify-center rounded-full bg-secondary">
            <DeviceIcon kind="pet" size={22} />
          </View>
          <View className="flex-1">
            <Text size="lg" weight="semibold">
              {pet.name}
            </Text>
            <Text size="sm" muted>
              {t('pet.lastVisit', { when: formatState(v('last_visit')) })}
            </Text>
          </View>
          <LucideChevronRight size={18} color={muted} />
        </View>

        <View className="flex-row px-4 pb-4 pt-2">
          <Stat label={t('pet.today')} value={formatState(v('visits_today'))} />
          <Stat label={t('pet.weight')} value={formatState(v('weight_7d'))} />
          <Stat label={t('pet.change')} value={formatState(v('weight_change'))} />
        </View>

        {flags.length ? (
          <View className="flex-row flex-wrap gap-2 px-4 pb-4">
            {flags.map((k) => (
              <Badge key={k} variant="warning">
                {t(`pet.flags.${k}`)}
              </Badge>
            ))}
          </View>
        ) : null}
      </Card>
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 gap-0.5">
      <Text size="xs" muted>
        {label}
      </Text>
      <Text weight="semibold">{value}</Text>
    </View>
  );
}
