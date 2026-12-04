/**
 * The household's day, from the add-on: every visit, meal, drink, cleaning
 * and fault, newest first, with their recordings.
 *
 * Day by day like the add-on's own Timeline (days are cut at the add-on's
 * local midnight), narrowed by cat and by kind. Today refreshes itself every
 * minute while the screen is open.
 */
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Alert, Button } from 'panelui-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAddon } from '../../addon/store';
import type { FilterKey, TimelineDay } from '../../addon/types';
import { Screen } from '../../components/screen';
import { isoDay, shiftDay } from '../../components/timeline/present';
import { EmptyNote, TimelineSkeleton } from '../../components/placeholders';
import { DayCalendar, DayStrip } from '../../components/timeline/day-picker';
import { Highlights } from '../../components/timeline/day-summary';
import { FilterBar } from '../../components/timeline/filter-sheet';
import { SessionCard } from '../../components/timeline/session-card';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

export default function Timeline() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ pet?: string }>();
  const { status, error, loadDay, retry } = useAddon();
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
    <Screen title={t('timeline.title')} onRefresh={load} header={<DayCalendar day={day} onChange={setDay} />}>
      <DayStrip day={day} onChange={setDay} />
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

      <FilterBar petId={petId} filter={filter} day={data} onPet={setPetId} onFilter={setFilter} />

      {loadError ? (
        <Alert variant="destructive">
          <Alert.Content>
            <Alert.Title>{t('common.failed')}</Alert.Title>
            <Alert.Description>{loadError}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {status !== 'unavailable' && (status !== 'ready' || (loading && !data)) ? (
        <TimelineSkeleton />
      ) : data && sessions.length === 0 ? (
        <EmptyNote
          title={day === isoDay(new Date()) ? t('timeline.emptyToday') : t('timeline.emptyTitle')}
          body={filter === 'all' && petId === null ? t('timeline.emptyBody') : t('timeline.emptyFiltered')}
        />
      ) : data ? (
        // A fling left or right moves a day, like turning a page.
        <GestureDetector gesture={swipe}>
          <View className="gap-4">
            {filter === 'all' && petId === null ? <Highlights day={data} /> : null}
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
