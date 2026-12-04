/**
 * A feeder's day: today's planned meals in order, each marked served, coming
 * up or missed against the feeds the add-on recorded, any extra (manual)
 * feeds, the last two weeks in grams, and the way into the meal plan.
 *
 * "Served" pairs a planned meal with a recorded feed that finished between 10
 * minutes before and an hour after it -- the device's own clock and the
 * transport both wander, and the add-on's missed-meal grace is of that order.
 */
import { router } from 'expo-router';
import { LucideCheck, LucideClock, LucideHand, LucideX, type LucideIcon } from 'lucide-react-native';
import { Button, Card, Switch, Text, toast } from 'panelui-native';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { deviceIdOf, useAddon } from '../../addon/store';
import type { AddonDevice, FeedMeal, FeedStats, FeedTarget } from '../../addon/types';
import type { PkDevice } from '../../ha/petkit';
import { ChartCard, DailyBars, shortDate } from '../charts';
import { Section } from '../screen';

const EARLY = 10 * 60;
const LATE = 60 * 60;

export function hhmmOf(secondOfDay: number): string {
  const h = Math.floor(secondOfDay / 3600);
  const m = Math.floor((secondOfDay % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "30 g" on a D3, "1.5 portions ≈ 15 g" elsewhere. */
export function amountText(t: FeedTarget, meal: FeedMeal, tr: (k: string, o?: Record<string, unknown>) => string): string {
  const total = meal.a1 + (t.dual ? meal.a2 : 0);
  if (t.unit === 'grams') return `${total} g`;
  const gpp = (t.value.gramsPerPortion as number | undefined) ?? t.gramsPerPortion;
  return tr('feeder.portions', { n: total, g: Math.round(total * gpp) });
}

/** Today's meals from the plan: groups whose weekdays include today (PetKit: 1 = Sunday). */
function mealsToday(t: FeedTarget): FeedMeal[] {
  const today = String(new Date().getDay() + 1);
  return t.value.schedule
    .filter((g) => g.re.split(',').includes(today))
    .flatMap((g) => g.it)
    .filter((m) => !m.off)
    .sort((a, b) => a.t - b.t);
}

type Status = 'served' | 'upcoming' | 'missed' | 'past';

const STATUS: Record<Status, { icon: LucideIcon; tone: string }> = {
  served: { icon: LucideCheck, tone: '--color-success' },
  upcoming: { icon: LucideClock, tone: '--color-muted-foreground' },
  missed: { icon: LucideX, tone: '--color-destructive' },
  past: { icon: LucideCheck, tone: '--color-muted-foreground' },
};

function MealRow({ time, amount, status, label }: { time: string; amount: string; status: Status | 'manual'; label: string }) {
  const s = status === 'manual' ? { icon: LucideHand, tone: '--color-info' } : STATUS[status];
  const color = useCSSVariable(s.tone) as string | undefined;
  const Icon = s.icon;
  return (
    <View className="flex-row items-center gap-3 px-4 py-3">
      <View
        className="h-8 w-8 items-center justify-center rounded-full"
        style={{ backgroundColor: color ? `${color}22` : undefined }}
      >
        <Icon size={15} color={color} />
      </View>
      <Text weight="semibold" className="w-14">
        {time}
      </Text>
      <Text className="flex-1" muted>
        {amount}
      </Text>
      <Text size="sm" style={{ color }}>
        {label}
      </Text>
    </View>
  );
}

export function FeederPanel({ device }: { device: PkDevice }) {
  const { t } = useTranslation();
  const { status, device: fetchDevice, feedStats, setFeedPaused } = useAddon();
  const id = deviceIdOf(device);
  const [info, setInfo] = useState<AddonDevice | null>(null);
  const [stats, setStats] = useState<FeedStats | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (id === null || status !== 'ready') return;
    const [d, s] = await Promise.all([fetchDevice(id).catch(() => null), feedStats(id, 14).catch(() => null)]);
    setInfo(d);
    setStats(s);
  }, [id, status, fetchDevice, feedStats]);

  useEffect(() => {
    void load();
  }, [load]);

  if (id === null || status !== 'ready') return null;
  const target = info?.schedules?.find((s) => s.kind === 'feed') as FeedTarget | undefined;
  const paused = info?.plan ? !info.plan.enabled : !!target?.value.paused;

  // Pair each planned meal with a recorded feed; what is left over was manual.
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const base = midnight.getTime() / 1000;
  const now = Date.now() / 1000;
  // The add-on's own dispense list: scheduled and manual feeds, with grams.
  // An add-on too old to send it gets past meals shown as done, not guessed.
  const known = Array.isArray(stats?.today);
  const unused = (stats?.today ?? []).filter((f) => !f.manual).map((f) => f.ts);
  const rows = target
    ? mealsToday(target).map((m) => {
        const at = base + m.t;
        let st: Status | 'past';
        if (at > now) st = 'upcoming';
        else if (!known) st = 'past';
        else {
          const i = unused.findIndex((f) => f >= at - EARLY && f <= at + LATE);
          if (i >= 0) unused.splice(i, 1);
          st = i >= 0 ? 'served' : at + LATE < now ? 'missed' : 'upcoming';
        }
        return { key: `p${m.t}`, time: hhmmOf(m.t), amount: amountText(target, m, t), status: st };
      })
    : [];
  const extra = (stats?.today ?? [])
    .filter((f) => f.manual)
    .map((f) => ({
      key: `m${f.ts}`,
      time: hhmmOf(Math.round(f.ts - base)),
      amount: f.grams ? `${Math.round(f.grams)} g` : '',
      status: 'manual' as const,
    }));
  const day = [...rows, ...extra].sort((a, b) => a.time.localeCompare(b.time));

  const togglePlan = async (on: boolean) => {
    setBusy(true);
    try {
      await setFeedPaused(id, !on);
      await load();
    } catch (e) {
      toast.show({ variant: 'destructive', label: t('common.failed'), description: String((e as Error).message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  const chart = (stats?.days ?? []).map((d) => ({ label: shortDate(d.date), grams: d.grams }));

  return (
    <>
      <Section title={t('feeder.today')}>
        <Card>
          {day.length ? (
            day.map((r, i) => (
              <View key={r.key} className={i > 0 ? 'border-t border-border' : ''}>
                <MealRow time={r.time} amount={r.amount} status={r.status} label={t(`feeder.status.${r.status}`)} />
              </View>
            ))
          ) : (
            <Text muted className="p-4">
              {paused ? t('feeder.pausedToday') : t('feeder.noMeals')}
            </Text>
          )}
          <View className="flex-row items-center gap-3 border-t border-border px-4 py-3">
            <Text className="flex-1">{t('feeder.planActive')}</Text>
            <Switch value={!paused} disabled={busy} onValueChange={togglePlan} accessibilityLabel={t('feeder.planActive')} />
          </View>
        </Card>
        {target ? (
          <Button
            variant="outline"
            className="rounded-full"
            onPress={() => router.push({ pathname: '/plan/[id]', params: { id: String(id), name: device.name } })}
          >
            {t('feeder.editPlan')}
          </Button>
        ) : null}
      </Section>

      {chart.some((c) => c.grams > 0) ? (
        <ChartCard
          title={t('feeder.chart')}
          value={stats?.planned ? t('feeder.planned', { n: Math.round(stats.planned) }) : undefined}
          caption={stats?.estimated ? t('feeder.estimated') : undefined}
        >
          <DailyBars data={chart} keys={[{ key: 'grams', colorIndex: 4 }]} />
        </ChartCard>
      ) : null}
    </>
  );
}
