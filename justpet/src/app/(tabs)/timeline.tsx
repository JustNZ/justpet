/**
 * The household's day, from the add-on: every visit, meal, drink, cleaning
 * and fault, newest first, with their recordings.
 *
 * Day by day like the add-on's own Timeline (days are cut at the add-on's
 * local midnight), narrowed by cat and by kind. Today refreshes itself every
 * minute while the screen is open.
 */
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { LucideChevronLeft, LucideChevronRight } from 'lucide-react-native';
import { Alert, Button, EmptyState, Skeleton, Text } from 'panelui-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { useAddon } from '../../addon/store';
import type { FilterKey, TimelineDay } from '../../addon/types';
import { PetAvatar } from '../../components/pet-avatar';
import { Screen } from '../../components/screen';
import { dayLabel, isoDay, shiftDay } from '../../components/timeline/present';
import { DaySummary, Highlights } from '../../components/timeline/day-summary';
import { SessionCard } from '../../components/timeline/session-card';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

const FILTERS: FilterKey[] = ['all', 'toileting', 'pet', 'feeding', 'drinking', 'cleaning', 'health_alert', 'fault'];

function Pill({ label, active, onPress, count }: { label: string; active: boolean; onPress: () => void; count?: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={`flex-row items-center gap-1.5 rounded-full border px-3.5 py-2 ${
        active ? 'border-primary bg-primary' : 'border-border bg-card'
      }`}
    >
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

function DaySwitcher({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const fg = useCSSVariable('--color-foreground') as string | undefined;
  const isToday = day === isoDay(new Date());
  return (
    <View className="flex-row items-center gap-1 rounded-full border border-border bg-card px-1 py-1">
      <Pressable onPress={() => onChange(shiftDay(day, -1))} className="p-1.5" accessibilityLabel="previous day">
        <LucideChevronLeft size={18} color={fg} />
      </Pressable>
      <Pressable onPress={() => onChange(isoDay(new Date()))} className="px-1">
        <Text size="sm" weight="semibold">
          {dayLabel(day)}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => !isToday && onChange(shiftDay(day, 1))}
        className={`p-1.5 ${isToday ? 'opacity-30' : ''}`}
        disabled={isToday}
        accessibilityLabel="next day"
      >
        <LucideChevronRight size={18} color={fg} />
      </Pressable>
    </View>
  );
}

export default function Timeline() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ pet?: string }>();
  const { status, error, pets, loadDay, retry } = useAddon();
  const [day, setDay] = useState(isoDay(new Date()));
  const [filter, setFilter] = useState<FilterKey>('all');
  const [petId, setPetId] = useState<number | null>(params.pet ? Number(params.pet) : null);
  const [data, setData] = useState<TimelineDay | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reqRef = useRef(0);

  useEffect(() => {
    if (params.pet) setPetId(Number(params.pet));
  }, [params.pet]);

  const load = useCallback(async () => {
    if (status !== 'ready') return;
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const d = await loadDay(day, filter, petId);
      if (req === reqRef.current) {
        setData(d);
        setLoadError(null);
      }
    } catch (e) {
      if (req === reqRef.current) setLoadError(String((e as Error).message ?? e));
    } finally {
      if (req === reqRef.current) setLoading(false);
    }
  }, [status, loadDay, day, filter, petId]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  // Today keeps itself current while the tab is open.
  useFocusEffect(
    useCallback(() => {
      if (day !== isoDay(new Date())) return;
      const id = setInterval(() => void load(), 60_000);
      return () => clearInterval(id);
    }, [day, load]),
  );

  const sessions = data?.sessions ?? [];

  const today = isoDay(new Date());
  const goDay = (by: number) =>
    setDay((d) => {
      const next = shiftDay(d, by);
      return next > today ? d : next;
    });
  const swipe = Gesture.Race(
    Gesture.Fling()
      .direction(1) // right: the day before
      .onEnd(() => runOnJS(goDay)(-1)),
    Gesture.Fling()
      .direction(2) // left: the day after
      .onEnd(() => runOnJS(goDay)(1)),
  );

  return (
    <Screen title={t('timeline.title')} onRefresh={load} header={<DaySwitcher day={day} onChange={setDay} />}>
      {status === 'unavailable' ? (
        <Alert variant="warning">
          <Alert.Content>
            <Alert.Title>{t('timeline.unavailableTitle')}</Alert.Title>
            <Alert.Description>
              {error === 'forbidden' ? t('timeline.forbidden') : t('timeline.unavailableBody')}
            </Alert.Description>
          </Alert.Content>
          <Button size="sm" variant="outline" onPress={retry}>
            {t('timeline.retry')}
          </Button>
        </Alert>
      ) : null}

      {pets.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 px-1">
          <Pressable onPress={() => setPetId(null)} className="items-center gap-1" accessibilityRole="button">
            <View
              className={`h-12 w-12 items-center justify-center rounded-full border-2 ${
                petId === null ? 'border-primary' : 'border-transparent'
              } bg-secondary`}
            >
              <Text size="xs" weight="semibold">
                {t('timeline.allPets')}
              </Text>
            </View>
          </Pressable>
          {pets.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => setPetId(petId === p.id ? null : p.id)}
              className="items-center gap-1"
              accessibilityRole="button"
              accessibilityLabel={p.name}
              accessibilityState={{ selected: petId === p.id }}
            >
              <View className={`rounded-full border-2 ${petId === p.id ? 'border-primary' : 'border-transparent'}`}>
                <PetAvatar petId={p.id} size={44} ring={false} />
              </View>
              <Text size="xs" muted={petId !== p.id} numberOfLines={1}>
                {p.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-1">
        {FILTERS.filter((f) => f === 'all' || f === filter || (data?.counts?.[f] ?? 0) > 0).map((f) => (
          <Pill
            key={f}
            label={t(`timeline.filters.${f}`)}
            count={data?.counts?.[f]}
            active={filter === f}
            onPress={() => setFilter(f)}
          />
        ))}
      </ScrollView>

      {loadError ? (
        <Alert variant="destructive">
          <Alert.Content>
            <Alert.Title>{t('common.failed')}</Alert.Title>
            <Alert.Description>{loadError}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {status !== 'unavailable' && (status !== 'ready' || (loading && !data)) ? (
        <View className="gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </View>
      ) : data && sessions.length === 0 ? (
        <EmptyState variant="card">
          <EmptyState.Header>
            <EmptyState.Title>{t('timeline.emptyTitle')}</EmptyState.Title>
            <EmptyState.Description>{t('timeline.emptyBody')}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      ) : data ? (
        // A fling left or right moves a day, like turning a page.
        <GestureDetector gesture={swipe}>
          <View className="gap-4">
            {filter === 'all' ? <DaySummary day={data} /> : null}
            {filter === 'all' ? <Highlights day={data} /> : null}
            <View>
              {sessions.map((s, i) => (
                <SessionCard key={s.id} s={s} last={i === sessions.length - 1} />
              ))}
            </View>
          </View>
        </GestureDetector>
      ) : null}
    </Screen>
  );
}
