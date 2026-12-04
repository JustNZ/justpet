/**
 * The top of a timeline day: what happened at a glance (from the add-on's own
 * per-filter counts, which ignore the active filter), and a strip of the day's
 * clips to tap straight into.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import {
  LucideDroplets,
  LucidePlay,
  LucideSparkles,
  LucideToilet,
  LucideTriangleAlert,
  LucideUtensilsCrossed,
  type LucideIcon,
} from 'lucide-react-native';
import { Card, Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { useAddon } from '../../addon/store';
import type { TimelineDay } from '../../addon/types';
import { PetAvatar } from '../pet-avatar';
import { hhmm, thumbPath, titleOf } from './present';

function Fact({ icon: Icon, value, label, tone }: { icon: LucideIcon; value: number; label: string; tone: string }) {
  const color = useCSSVariable(tone) as string | undefined;
  return (
    <View className="min-w-[30%] flex-1 items-center gap-1 py-1">
      <Icon size={18} color={color} />
      <Text size="lg" weight="bold">
        {value}
      </Text>
      <Text size="xs" muted numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function DaySummary({ day }: { day: TimelineDay }) {
  const { t } = useTranslation();
  const c = day.counts;
  const issues = (c.health_alert ?? 0) + (c.fault ?? 0);
  const facts = [
    { key: 'toileting', icon: LucideToilet, value: c.toileting ?? 0, tone: '--color-primary' },
    { key: 'feeding', icon: LucideUtensilsCrossed, value: c.feeding ?? 0, tone: '--color-success' },
    { key: 'drinking', icon: LucideDroplets, value: c.drinking ?? 0, tone: '--color-info' },
    { key: 'cleaning', icon: LucideSparkles, value: c.cleaning ?? 0, tone: '--color-info' },
  ].filter((f) => f.value > 0);

  if (!facts.length && !issues) return null;
  return (
    <Card className="flex-row flex-wrap px-2 py-3">
      {facts.map((f) => (
        <Fact key={f.key} icon={f.icon} value={f.value} label={t(`timeline.sum.${f.key}`)} tone={f.tone} />
      ))}
      {issues ? (
        <Fact icon={LucideTriangleAlert} value={issues} label={t('timeline.sum.issues')} tone="--color-warning" />
      ) : null}
    </Card>
  );
}

export function Highlights({ day }: { day: TimelineDay }) {
  const { t } = useTranslation();
  const { thumb } = useAddon();
  const clips = day.sessions.filter((s) => s.media?.highlight_url || s.media?.playback_url);
  if (clips.length < 2) return null;

  return (
    <View className="gap-2">
      <Text size="sm" weight="medium" className="px-1 uppercase tracking-wide text-muted-foreground">
        {t('timeline.highlights')}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 px-1">
        {clips.map((s) => {
          const still = thumb(thumbPath(s.media));
          return (
            <Pressable
              key={s.id}
              onPress={() => router.push({ pathname: '/event/[id]', params: { id: String(s.id) } })}
              className="w-36 gap-1.5"
              accessibilityRole="button"
              accessibilityLabel={`${hhmm(s.display_ts ?? s.ts)} ${titleOf(s)}`}
            >
              <View className="h-36 w-36 overflow-hidden rounded-2xl bg-secondary">
                {still ? (
                  <Image source={still} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
                ) : null}
                <View className="absolute bottom-2 left-2 flex-row items-center gap-1 rounded-full bg-black/55 px-2 py-1">
                  <LucidePlay size={10} color="#FFFFFF" fill="#FFFFFF" />
                  <Text size="xs" weight="semibold" className="text-white">
                    {hhmm(s.display_ts ?? s.ts)}
                  </Text>
                </View>
                {s.pet_id != null ? (
                  <View className="absolute right-2 top-2">
                    <PetAvatar petId={s.pet_id} size={26} ring={false} />
                  </View>
                ) : null}
              </View>
              <Text size="xs" muted numberOfLines={1}>
                {titleOf(s)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
