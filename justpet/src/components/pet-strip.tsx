/**
 * The cats across the top of Home: an avatar each, ringed amber when one of
 * the add-on's health signs is up, with when she was last on the litter box.
 */
import { router } from 'expo-router';
import { Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView } from 'react-native';
import { reader } from '../devices/view-models';
import type { PkDevice } from '../ha/petkit';
import { useHA } from '../ha/store';
import { relativeTime } from '../lib/format';
import { petIdOf } from '../addon/store';
import { PetAvatar } from './pet-avatar';
import { PET_FLAGS } from './pet-card';

function PetChip({ pet }: { pet: PkDevice }) {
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
      <PetAvatar petId={petIdOf(pet)} size={80} flagged={flagged} />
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
        <PetChip key={p.id} pet={p} />
      ))}
    </ScrollView>
  );
}
