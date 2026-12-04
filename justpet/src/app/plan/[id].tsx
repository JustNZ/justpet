/**
 * A feeder's meal plan: weekday groups, each with its meals -- time, amount,
 * on/off -- edited here and saved to the add-on, which serves it to the
 * feeder (`api/devices/{id}/schedule`, target `feed_schedule`).
 *
 * Amounts move on the model's own grid (`step`: tenths of a portion on a
 * D4, whole grams on a D3) and a meal's id is the add-on's to derive from its
 * time, so the app never sends one. A switched-off meal stays in the plan and
 * is simply not served.
 */
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { LucideMinus, LucidePlus, LucideTrash2 } from 'lucide-react-native';
import { Button, Card, EmptyState, Skeleton, Switch, Text, TimePicker, toast } from 'panelui-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { useAddon } from '../../addon/store';
import type { FeedGroup, FeedMeal, FeedTarget } from '../../addon/types';
import { amountText, hhmmOf } from '../../components/device/feeder-panel';
import { Screen, Section } from '../../components/screen';

/** Monday first, as people read a week; PetKit numbers Sunday 1 .. Saturday 7. */
const WEEK = [2, 3, 4, 5, 6, 7, 1];

function round(n: number, step: number): number {
  return Math.round(Math.round(n / step) * step * 1000) / 1000;
}

function MealEditor({
  meal,
  target,
  onChange,
  onRemove,
}: {
  meal: FeedMeal;
  target: FeedTarget;
  onChange: (m: FeedMeal) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const [fg, danger] = useCSSVariable(['--color-foreground', '--color-destructive']) as string[];
  const step = target.step || 1;
  const max = target.unit === 'grams' ? 200 : 10;
  const set = (a1: number) => onChange({ ...meal, a1: Math.max(step, Math.min(max, round(a1, step))) });
  const bump = target.unit === 'grams' ? 5 : step;

  return (
    <View className="gap-2 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <TimePicker
          value={{ hour: Math.floor(meal.t / 3600), minute: Math.floor((meal.t % 3600) / 60) }}
          onValueChange={(v) => onChange({ ...meal, t: v.hour * 3600 + v.minute * 60 })}
          hourCycle={24}
          minuteStep={5}
          presentation="bottom-sheet"
          format={(v) => `${String(v.hour).padStart(2, '0')}:${String(v.minute).padStart(2, '0')}`}
        >
          <Pressable className="rounded-xl bg-secondary px-3 py-2" accessibilityRole="button">
            <Text size="lg" weight="bold">
              {hhmmOf(meal.t)}
            </Text>
          </Pressable>
        </TimePicker>
        <View className="flex-1 flex-row items-center justify-end gap-2">
          <Button size="sm" variant="outline" onPress={() => set(meal.a1 - bump)} accessibilityLabel="-">
            <LucideMinus size={14} color={fg} />
          </Button>
          <Text weight="semibold" className="min-w-20 text-center">
            {amountText(target, meal, t)}
          </Text>
          <Button size="sm" variant="outline" onPress={() => set(meal.a1 + bump)} accessibilityLabel="+">
            <LucidePlus size={14} color={fg} />
          </Button>
        </View>
      </View>
      <View className="flex-row items-center gap-3">
        <Switch
          size="sm"
          value={!meal.off}
          onValueChange={(on) => onChange({ ...meal, off: on ? undefined : 1 })}
          accessibilityLabel={t('plan.mealOn')}
        />
        <Text size="sm" muted className="flex-1">
          {meal.off ? t('plan.mealOff') : t('plan.mealOn')}
        </Text>
        <Pressable onPress={onRemove} className="p-1" accessibilityLabel={t('plan.remove')}>
          <LucideTrash2 size={18} color={danger} />
        </Pressable>
      </View>
    </View>
  );
}

export default function PlanScreen() {
  const { t } = useTranslation();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { status, device, saveFeedSchedule } = useAddon();
  const [target, setTarget] = useState<FeedTarget | null>(null);
  const [groups, setGroups] = useState<FeedGroup[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (status !== 'ready') return;
    void device(Number(id))
      .then((d) => {
        const ft = d.schedules?.find((s) => s.kind === 'feed') as FeedTarget | undefined;
        setTarget(ft ?? null);
        setGroups(JSON.parse(JSON.stringify(ft?.value.schedule ?? [])));
      })
      .catch(() => setGroups([]));
  }, [status, id, device]);

  const update = (gi: number, g: FeedGroup) => {
    setGroups((all) => (all ? all.map((x, i) => (i === gi ? g : x)) : all));
    setDirty(true);
  };

  const save = async () => {
    if (!target || !groups) return;
    setSaving(true);
    try {
      const schedule = groups
        .filter((g) => g.re)
        .map((g) => ({ re: g.re, it: [...g.it].sort((a, b) => a.t - b.t).map(({ id: _id, ...m }) => m) }));
      await saveFeedSchedule(Number(id), { ...target.value, schedule });
      toast.show({ variant: 'success', label: t('plan.saved') });
      setDirty(false);
      router.back();
    } catch (e) {
      toast.show({ variant: 'destructive', label: t('common.failed'), description: String((e as Error).message ?? e) });
    } finally {
      setSaving(false);
    }
  };

  const newMeal = (): FeedMeal => ({ t: 8 * 3600, a1: target?.unit === 'grams' ? 20 : 1, a2: 0 });

  return (
    <Screen withHeader>
      <Stack.Screen options={{ title: name ? t('plan.titleOf', { name }) : t('plan.title') }} />
      {!groups ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !target ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('plan.unavailable')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      ) : (
        <>
          {groups.map((g, gi) => {
            const days = g.re ? g.re.split(',') : [];
            return (
              <Section
                key={gi}
                title={groups.length > 1 ? t('plan.group', { n: gi + 1 }) : t('plan.meals')}
              >
                <Card>
                  <View className="flex-row justify-between gap-1 px-3 pb-2 pt-3">
                    {WEEK.map((d) => {
                      const on = days.includes(String(d));
                      return (
                        <Pressable
                          key={d}
                          onPress={() => {
                            const next = on ? days.filter((x) => x !== String(d)) : [...days, String(d)];
                            update(gi, { ...g, re: next.sort().join(',') });
                          }}
                          className={`h-10 w-10 items-center justify-center rounded-full ${on ? 'bg-primary' : 'bg-secondary'}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                        >
                          <Text size="sm" weight="semibold" className={on ? 'text-primary-foreground' : 'text-foreground'}>
                            {(t('plan.weekdays', { returnObjects: true }) as string[])[d - 1]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {[...g.it]
                    .map((m, mi) => ({ m, mi }))
                    .sort((a, b) => a.m.t - b.m.t)
                    .map(({ m, mi }) => (
                      <View key={mi} className="border-t border-border">
                        <MealEditor
                          meal={m}
                          target={target}
                          onChange={(nm) => update(gi, { ...g, it: g.it.map((x, i) => (i === mi ? nm : x)) })}
                          onRemove={() => update(gi, { ...g, it: g.it.filter((_, i) => i !== mi) })}
                        />
                      </View>
                    ))}
                  <Pressable
                    onPress={() => update(gi, { ...g, it: [...g.it, newMeal()] })}
                    className="items-center border-t border-border py-3"
                    accessibilityRole="button"
                  >
                    <Text weight="semibold" className="text-primary">
                      {t('plan.addMeal')}
                    </Text>
                  </Pressable>
                </Card>
              </Section>
            );
          })}
          {groups.length === 0 ? (
            <Button
              variant="outline"
              className="rounded-full"
              onPress={() => {
                setGroups([{ re: '1,2,3,4,5,6,7', it: [newMeal()] }]);
                setDirty(true);
              }}
            >
              {t('plan.addFirst')}
            </Button>
          ) : null}
          <Button size="lg" className="rounded-full" disabled={!dirty} loading={saving} onPress={save}>
            {t('plan.save')}
          </Button>
          <Text size="xs" muted className="text-center">
            {t('plan.note')}
          </Text>
        </>
      )}
    </Screen>
  );
}
