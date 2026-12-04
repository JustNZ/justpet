/**
 * A cat's health profile: who she is, the signs the add-on raises about her,
 * and her days -- weight, litter visits, what the box saw, what she ate --
 * over a week, a month or three, with a vet report to share.
 *
 * Today's figures come from her HA pet device; the history from the add-on
 * (`api/pets/{id}/history`), the same visits and weighings everywhere.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { LucideFileText, LucideHistory } from 'lucide-react-native';
import { Alert, Button, Card, EmptyState, Skeleton, Text, toast } from 'panelui-native';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { petIdOf, useAddon } from '../../addon/store';
import type { PetDay } from '../../addon/types';
import { AvatarPicker } from '../../components/avatar-picker';
import { ChartCard, DailyBars, DailyLine, RangeSwitch, shortDate } from '../../components/charts';
import { EntitySections } from '../../components/entity-sections';
import { PET_FLAGS } from '../../components/pet-card';
import { Screen, Section } from '../../components/screen';
import type { PkDevice } from '../../ha/petkit';
import { useDevice, useHA } from '../../ha/store';
import { formatState } from '../../lib/format';
import { petColor } from '../../lib/names';
import { shareVetReport } from '../../lib/vet-report';

/** HA pet sensors shown as tiles; the history covers the rest. */
const TILES = ['visits_today', 'weight_7d', 'usual_visits', 'last_visit_duration'] as const;
/** Shown by the charts or the tiles, so not repeated in "all values". */
const COVERED: string[] = [
  ...TILES,
  ...PET_FLAGS,
  'last_visit',
  'visits_24h',
  'weight_change',
  'last_visit_weight',
  'last_device_used',
  'urine_clumps_today',
  'soft_stools_7d',
  'hard_stools_7d',
];
const RANGES = [7, 30, 90];

function kg(grams: number, lang: string): string {
  const v = (grams / 1000).toFixed(2);
  return `${lang === 'de' ? v.replace('.', ',') : v} kg`;
}

export default function PetScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pet = useDevice(id);
  if (!pet) {
    return (
      <Screen withHeader>
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('pet.notFound')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen withHeader>
      <Stack.Screen options={{ title: pet.name }} />
      <PetBody pet={pet} />
    </Screen>
  );
}

function PetBody({ pet }: { pet: PkDevice }) {
  const { t, i18n } = useTranslation();
  const { states } = useHA();
  const { status, petHistory } = useAddon();
  const [range, setRange] = useState(30);
  const [days, setDays] = useState<PetDay[] | null>(null);
  const [historyMissing, setHistoryMissing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const petId = petIdOf(pet);
  // Her own colour, the one her avatar wears, on her charts.
  const color = petColor(petId);
  const [warn, fg] = useCSSVariable(['--color-warning', '--color-foreground']) as string[];

  const v = (key: string) => {
    const eid = pet.byKey[key];
    return eid ? states[eid] : undefined;
  };
  const flags = PET_FLAGS.filter((k) => v(k)?.state === 'on');

  const load = useCallback(async () => {
    if (petId === null || status !== 'ready') return;
    try {
      setDays((await petHistory(petId, range)).days);
      setHistoryMissing(false);
    } catch {
      // An add-on from before `api/pets/{id}/history`.
      setDays([]);
      setHistoryMissing(true);
    }
  }, [petId, status, petHistory, range]);

  useEffect(() => {
    setDays(null);
    void load();
  }, [load]);

  const rows = (days ?? []).map((d) => ({ ...d, label: shortDate(d.date) }));
  const weights = rows.map((r) => r.weight).filter((w): w is number => w !== null);
  const analysed = rows.some((r) => r.analysed > 0);
  const fed = rows.some((r) => r.meals > 0);
  const weightChange =
    weights.length >= 2 ? ((weights[weights.length - 1] - weights[0]) / weights[0]) * 100 : null;
  const avg = (key: 'visits' | 'grams') => (rows.length ? rows.reduce((n, r) => n + r[key], 0) / rows.length : 0);

  const exportReport = async () => {
    if (petId === null) return;
    setExporting(true);
    try {
      // At least a month for the vet, whatever range is on screen.
      const history = range >= 30 && days ? days : (await petHistory(petId, 30)).days;
      await shareVetReport(pet.name, history, flags.map((k) => t(`pet.flags.${k}`)));
    } catch (e) {
      toast.show({ variant: 'destructive', label: t('common.failed'), description: String((e as Error).message ?? e) });
    } finally {
      setExporting(false);
    }
  };

  const rest = { ...pet, entities: pet.entities.filter((e) => !COVERED.includes(e.key)) };

  return (
    <>
      <View className="items-center gap-2 py-3">
        <AvatarPicker pet={pet} flagged={flags.length > 0} />
        <Text size="2xl" weight="bold">
          {pet.name}
        </Text>
        <Text muted>{t('pet.lastVisit', { when: formatState(v('last_visit')) })}</Text>
        <View className="flex-row gap-2 pt-1">
          {petId !== null ? (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              startContent={<LucideHistory size={15} color={fg} />}
              onPress={() => router.navigate({ pathname: '/timeline', params: { pet: String(petId) } })}
            >
              {t('pet.showTimeline')}
            </Button>
          ) : null}
          {petId !== null && status === 'ready' && !historyMissing ? (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              loading={exporting}
              startContent={<LucideFileText size={15} color={fg} />}
              onPress={exportReport}
            >
              {t('pet.vetReport')}
            </Button>
          ) : null}
        </View>
      </View>

      {flags.map((k) => (
        <Alert key={k} variant="warning">
          <Alert.Content>
            <Alert.Title>{t(`pet.flags.${k}`)}</Alert.Title>
            <Alert.Description>{t('pet.flagBody', { name: pet.name })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ))}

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

      {petId !== null ? (
        <Section title={t('pet.history')}>
          <RangeSwitch value={range} options={RANGES} onChange={setRange} label={(n) => t('pet.days', { n })} />
          {historyMissing ? (
            <Card className="p-4">
              <Text muted>{t('pet.historyMissing')}</Text>
            </Card>
          ) : days === null ? (
            <View className="gap-3">
              <Skeleton className="h-48 rounded-2xl" />
              <Skeleton className="h-48 rounded-2xl" />
            </View>
          ) : (
            <View className="gap-3">
              <ChartCard
                title={t('pet.chartWeight')}
                value={weights.length ? kg(weights[weights.length - 1], i18n.language) : undefined}
                caption={
                  weightChange === null
                    ? t('pet.chartWeightEmpty')
                    : t('pet.chartWeightChange', {
                        pct: `${weightChange > 0 ? '+' : ''}${weightChange.toFixed(1)}`,
                        n: range,
                      })
                }
              >
                <DailyLine data={rows} dataKey="weight" color={color} />
              </ChartCard>

              <ChartCard title={t('pet.chartVisits')} value={t('pet.perDay', { n: avg('visits').toFixed(1) })}>
                <DailyBars data={rows} keys={[{ key: 'visits', color }]} />
              </ChartCard>

              {analysed ? (
                <ChartCard title={t('pet.chartStool')} caption={t('pet.chartStoolCaption')}>
                  <DailyBars
                    data={rows}
                    stacked
                    keys={[
                      { key: 'hard_stools', colorIndex: 2 },
                      { key: 'soft_stools', color: warn },
                      { key: 'urine_clumps', colorIndex: 3 },
                    ]}
                  />
                  <View className="flex-row flex-wrap gap-3">
                    <Legend color="--color-chart-2" label={t('pet.legendFirm')} />
                    <Legend color="--color-warning" label={t('pet.legendSoft')} />
                    <Legend color="--color-chart-3" label={t('pet.legendUrine')} />
                  </View>
                </ChartCard>
              ) : null}

              {fed ? (
                <ChartCard title={t('pet.chartFood')} value={t('pet.gramsPerDay', { n: Math.round(avg('grams')) })}>
                  <DailyBars data={rows} keys={[{ key: 'grams', colorIndex: 4 }]} />
                </ChartCard>
              ) : null}
            </View>
          )}
        </Section>
      ) : null}

      {rest.entities.length ? <EntitySections device={rest} /> : null}
    </>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  const c = useCSSVariable(color) as string | undefined;
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} />
      <Text size="xs" muted>
        {label}
      </Text>
    </View>
  );
}
