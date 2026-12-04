/**
 * The cats across the top of Home: an avatar each, ringed amber when one of
 * the add-on's health signs is up, with when she was last on the litter box.
 */
import { router } from 'expo-router';
import { Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { reader } from '../devices/view-models';
import type { PkDevice } from '../ha/petkit';
import { useHA } from '../ha/store';
import { relativeTime } from '../lib/format';
import { DeviceIcon } from './device-icon';
import { PET_FLAGS } from './pet-card';

function PetAvatar({ pet }: { pet: PkDevice }) {
  const { t } = useTranslation();
  const { states } = useHA();
  const r = reader(pet, states);
  const flagged = PET_FLAGS.some((k) => r.on(k));
  const last = r.time('last_visit');

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/pet/[id]', params: { id: pet.id } })}
      accessibilityRole="button"
      accessibilityLabel={pet.name}
      className="w-24 items-center gap-1.5"
    >
      <View
        className={`h-20 w-20 items-center justify-center rounded-full border-[3px] ${
          flagged ? 'border-warning' : 'border-primary/40'
        } bg-secondary`}
      >
        <DeviceIcon kind="pet" size={34} />
        {flagged ? (
          <View className="absolute -right-0.5 -top-0.5 h-5 w-5 items-center justify-center rounded-full bg-warning">
            <Text size="xs" weight="bold" className="text-white">
              !
            </Text>
          </View>
        ) : null}
      </View>
      <Text size="sm" weight="semibold" numberOfLines={1}>
        {pet.name}
      </Text>
      <Text size="xs" muted numberOfLines={1}>
        {last ? relativeTime(last) : t('home.noVisit')}
      </Text>
    </Pressable>
  );
}

export function PetStrip({ pets }: { pets: PkDevice[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-1">
      {pets.map((p) => (
        <PetAvatar key={p.id} pet={p} />
      ))}
    </ScrollView>
  );
}
