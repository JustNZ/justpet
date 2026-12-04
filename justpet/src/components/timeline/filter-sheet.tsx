/**
 * The timeline's filters, out of the way until they are wanted: one "Filter"
 * pill, the active filters beside it as chips that clear with a tap, and a
 * sheet holding the choices -- which cat, and which kind of event with how
 * many there were that day (the add-on's counts, which ignore the active
 * kind filter so the numbers stay put while one is chosen).
 */
import { LucideSlidersHorizontal, LucideX } from 'lucide-react-native';
import { BottomSheet, Button, Text } from 'panelui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { useAddon } from '../../addon/store';
import type { FilterKey, TimelineDay } from '../../addon/types';
import { PetAvatar } from '../pet-avatar';

export const FILTERS: FilterKey[] = [
  'all',
  'toileting',
  'pet',
  'feeding',
  'drinking',
  'cleaning',
  'health_alert',
  'fault',
];

function Chip({
  label,
  active,
  onPress,
  count,
  leading,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  count?: number;
  leading?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={`flex-row items-center gap-2 rounded-full border py-1.5 ${leading ? 'pl-1.5 pr-3.5' : 'px-3.5'} ${
        active ? 'border-primary bg-primary' : 'border-border bg-card'
      }`}
    >
      {leading}
      <Text size="sm" weight="medium" className={active ? 'text-primary-foreground' : 'text-foreground'}>
        {label}
      </Text>
      {count !== undefined ? (
        <Text size="xs" className={active ? 'text-primary-foreground/70' : 'text-muted-foreground'}>
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function FilterBar({
  petId,
  filter,
  day,
  onPet,
  onFilter,
}: {
  petId: number | null;
  filter: FilterKey;
  day: TimelineDay | null;
  onPet: (id: number | null) => void;
  onFilter: (f: FilterKey) => void;
}) {
  const { t } = useTranslation();
  const { pets } = useAddon();
  const [open, setOpen] = useState(false);
  const [fg, primaryFg] = useCSSVariable(['--color-foreground', '--color-primary-foreground']) as string[];
  const pet = pets.find((p) => p.id === petId);
  const active = (petId !== null ? 1 : 0) + (filter !== 'all' ? 1 : 0);
  const total = day?.counts?.all;

  return (
    <>
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t('timeline.filter')}
          className={`flex-row items-center gap-2 rounded-full border px-3.5 py-2 ${
            active ? 'border-primary bg-primary' : 'border-border bg-card'
          }`}
        >
          <LucideSlidersHorizontal size={15} color={active ? primaryFg : fg} />
          <Text size="sm" weight="medium" className={active ? 'text-primary-foreground' : 'text-foreground'}>
            {active ? `${t('timeline.filter')} · ${active}` : t('timeline.filter')}
          </Text>
        </Pressable>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2" className="flex-1">
          {pet ? (
            <Pressable
              onPress={() => onPet(null)}
              className="flex-row items-center gap-1.5 rounded-full border border-border bg-card py-1 pl-1 pr-2.5"
              accessibilityRole="button"
              accessibilityLabel={`${pet.name} ×`}
            >
              <PetAvatar petId={pet.id} size={24} ring={false} />
              <Text size="sm">{pet.name}</Text>
              <LucideX size={13} color={fg} />
            </Pressable>
          ) : null}
          {filter !== 'all' ? (
            <Pressable
              onPress={() => onFilter('all')}
              className="flex-row items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5"
              accessibilityRole="button"
            >
              <Text size="sm">{t(`timeline.filters.${filter}`)}</Text>
              <LucideX size={13} color={fg} />
            </Pressable>
          ) : null}
        </ScrollView>
        {total !== undefined && !active ? (
          <Text size="sm" muted>
            {t('timeline.events', { n: total })}
          </Text>
        ) : null}
      </View>

      <BottomSheet open={open} onOpenChange={setOpen}>
        <BottomSheet.Content>
          <BottomSheet.Header title={t('timeline.filter')} />
          <BottomSheet.Body>
            <View className="gap-5 pb-2">
              {pets.length > 1 ? (
                <View className="gap-2">
                  <Text size="sm" weight="medium" muted className="uppercase tracking-wide">
                    {t('timeline.filterPet')}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    <Chip label={t('timeline.allPets')} active={petId === null} onPress={() => onPet(null)} />
                    {pets.map((p) => (
                      <Chip
                        key={p.id}
                        label={p.name}
                        active={petId === p.id}
                        onPress={() => onPet(petId === p.id ? null : p.id)}
                        leading={<PetAvatar petId={p.id} size={26} ring={false} />}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
              <View className="gap-2">
                <Text size="sm" weight="medium" muted className="uppercase tracking-wide">
                  {t('timeline.filterKind')}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {FILTERS.filter((f) => f === 'all' || f === filter || (day?.counts?.[f] ?? 0) > 0).map((f) => (
                    <Chip
                      key={f}
                      label={t(`timeline.filters.${f}`)}
                      count={day?.counts?.[f]}
                      active={filter === f}
                      onPress={() => onFilter(f)}
                    />
                  ))}
                </View>
              </View>
              <Button className="rounded-full" onPress={() => setOpen(false)}>
                {t('timeline.filterDone')}
              </Button>
            </View>
          </BottomSheet.Body>
        </BottomSheet.Content>
      </BottomSheet>
    </>
  );
}
