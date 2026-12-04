/**
 * Home's "today": per cat, a ring for the litter box (visits so far against
 * her usual day) and one for food (served so far against her feeders' plan),
 * one household ring for water (the fountain cannot tell cats apart, so
 * drinks are counted for everyone, against the last week's average), and a
 * few plain-language notes drawn from the same numbers.
 *
 * Every figure is one the add-on or HA already holds: the pets overview, each
 * feeder's plan, HA's pet sensors and the fountain's drink counter.
 */
import { router } from 'expo-router';
import { Card, Text } from 'panelui-native';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useCSSVariable } from 'uniwind';
import { petIdOf, useAddon } from '../../addon/store';
import type { PetOverview } from '../../addon/types';
import { dailySeries } from '../../ha/history';
import type { PkDevice } from '../../ha/petkit';
import { useHA } from '../../ha/store';
import { LucideDroplet } from 'lucide-react-native';
import { petColor } from '../../lib/names';
import { PetAvatar } from '../pet-avatar';

function Ring({
  pct,
  tone,
  color: own,
  size = 46,
  label,
  value,
}: {
  pct: number | null;
  tone: string;
  /** A colour of its own (a cat's), over the theme token. */
  color?: string;
  size?: number;
  label: string;
  value: string;
}) {
  const [token, track] = useCSSVariable([tone, '--color-muted']) as string[];
  const color = own ?? token;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const fill = pct === null ? 0 : Math.max(0, Math.min(1, pct));
  return (
    <View className="items-center gap-1">
      <View style={{ width: size, height: size }} className="items-center justify-center">
        <Svg width={size} height={size} style={{ position: 'absolute' }}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
          {fill > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${len * fill} ${len}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
          ) : null}
        </Svg>
        <Text size="xs" weight="bold">
          {value}
        </Text>
      </View>
      <Text size="xs" muted>
        {label}
      </Text>
    </View>
  );
}

interface Line {
  pet: PkDevice;
  overview: PetOverview | undefined;
  planned: number | null;
}

export function TodayCard({ pets }: { pets: PkDevice[] }) {
  const { t } = useTranslation();
  const { devices, states, ws } = useHA();
  const { status, petsOverview, device } = useAddon();
  const [lines, setLines] = useState<Line[] | null>(null);
  const [water, setWater] = useState<{ today: number; avg: number } | null>(null);

  const fountain = devices.find((d) => d.kind === 'fountain');
  const drinksId = fountain
    ? ['ctw3_drinks_today', 'w5_drinks_today', 'drink_times'].map((k) => fountain.byKey[k]).find(Boolean)
    : undefined;

  const load = useCallback(async () => {
    if (status !== 'ready') return;
    const overview = await petsOverview().catch(() => [] as PetOverview[]);
    // Each feeder's daily plan, once, shared by the cats it feeds.
    const feederIds = [...new Set(overview.flatMap((o) => o.feeder_ids))];
    const plans = new Map<number, number | null>();
    await Promise.all(
      feederIds.map(async (fid) => {
        const d = await device(fid).catch(() => null);
        plans.set(fid, d?.plan?.enabled === false ? null : (d?.plan?.dailyGrams ?? null));
      }),
    );
    setLines(
      pets.map((pet) => {
        const o = overview.find((x) => x.id === petIdOf(pet));
        const planned = o?.feeder_ids.reduce<number | null>((n, fid) => {
          const p = plans.get(fid);
          return p == null ? n : (n ?? 0) + p;
        }, null);
        return { pet, overview: o, planned: planned ?? null };
      }),
    );
  }, [status, petsOverview, device, pets]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!drinksId) return;
    void dailySeries(ws, drinksId, 8, 'max')
      .then((s) => {
        const past = s.slice(0, -1).map((p) => p.value).filter((v): v is number => v !== null);
        const today = Number(states[drinksId]?.state) || (s.at(-1)?.value ?? 0);
        setWater({ today, avg: past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0 });
      })
      .catch(() => setWater(null));
  }, [ws, drinksId, states]);

  if (!lines || !lines.length) return null;

  // Notes: only what is worth saying today, most important first.
  const hour = new Date().getHours();
  const notes: string[] = [];
  for (const { pet, overview: o, planned } of lines) {
    if (!o) continue;
    const usual = o.health.visits_per_day ?? 0;
    if (hour >= 18 && o.today.visits === 0 && usual >= 1) notes.push(t('today.noVisitYet', { name: pet.name }));
    if (o.health.alerts?.soft_stool) notes.push(t('today.softStool', { name: pet.name }));
    const change = o.health.weight_change_pct;
    if (change !== null && Math.abs(change) >= 3)
      notes.push(t(change < 0 ? 'today.weightDown' : 'today.weightUp', { name: pet.name, pct: Math.abs(change).toFixed(1) }));
    if (hour >= 20 && planned && o.today.grams < planned * 0.5)
      notes.push(t('today.lessFood', { name: pet.name, g: Math.round(o.today.grams), plan: Math.round(planned) }));
  }
  if (water && water.avg >= 3 && hour >= 18 && water.today < water.avg * 0.5)
    notes.push(t('today.lessWater', { n: water.today, avg: Math.round(water.avg) }));

  return (
    <View className="gap-3">
      <Card className="gap-1 p-2">
        {lines.map(({ pet, overview: o, planned }, i) => {
          const usual = o?.health.visits_per_day ?? null;
          const visits = o?.today.visits ?? Number(states[pet.byKey.visits_today]?.state ?? 0);
          return (
            <Pressable
              key={pet.id}
              onPress={() => router.push({ pathname: '/pet/[id]', params: { id: pet.id } })}
              className={`flex-row items-center gap-3 px-2 py-2 ${i > 0 ? 'border-t border-border' : ''}`}
              accessibilityRole="button"
              accessibilityLabel={pet.name}
            >
              <PetAvatar petId={petIdOf(pet)} size={44} ring={false} />
              <Text weight="semibold" className="flex-1" numberOfLines={1}>
                {pet.name}
              </Text>
              <Ring
                pct={usual ? visits / usual : visits ? 1 : 0}
                tone="--color-primary"
                color={petColor(petIdOf(pet))}
                label={t('today.litter')}
                value={String(visits)}
              />
              <Ring
                pct={planned ? (o?.today.grams ?? 0) / planned : null}
                tone="--color-success"
                label={t('today.food')}
                value={o && o.feeder_ids.length ? `${Math.round(o.today.grams)}` : '–'}
              />
            </Pressable>
          );
        })}
        {water ? <WaterRow today={water.today} avg={water.avg} /> : null}
      </Card>
      {notes.length ? (
        <View className="gap-2">
          {notes.slice(0, 3).map((n) => (
            <Card key={n} className="px-4 py-3">
              <Text size="sm">{n}</Text>
            </Card>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The household's water, as the card's footer rather than a fourth "cat":
 * the fountain cannot tell cats apart, so it gets an icon where a cat has her
 * face, the count large on the right, and -- once there is a week to compare
 * with -- a thin bar of today against the usual day.
 */
function WaterRow({ today, avg }: { today: number; avg: number }) {
  const { t } = useTranslation();
  const [info, track] = useCSSVariable(['--color-info', '--color-muted']) as string[];
  const pct = avg > 0 ? Math.min(1, today / avg) : null;
  return (
    <View className="flex-row items-center gap-3 border-t border-border px-2 pb-2 pt-3">
      <View
        className="h-11 w-11 items-center justify-center rounded-full"
        style={{ backgroundColor: info ? `${info}22` : undefined }}
      >
        <LucideDroplet size={20} color={info} />
      </View>
      <View className="flex-1 gap-1.5">
        <View>
          <Text weight="semibold">{t('today.waterTitle')}</Text>
          <Text size="xs" muted numberOfLines={1}>
            {avg > 0 ? t('today.waterUsual', { n: Math.round(avg) }) : t('today.waterAllCats')}
          </Text>
        </View>
        {pct !== null ? (
          <View className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: track }}>
            <View className="h-full rounded-full" style={{ width: `${Math.max(4, pct * 100)}%`, backgroundColor: info }} />
          </View>
        ) : null}
      </View>
      <View className="min-w-14 items-end">
        <Text size="xl" weight="bold">
          {`${today}×`}
        </Text>
        <Text size="xs" muted>
          {t('today.drinks')}
        </Text>
      </View>
    </View>
  );
}
