/**
 * A litter box's own page parts: the live camera (when the add-on serves a
 * stream for it), today's cleanings from the add-on's timeline, and the
 * litter weight over the last weeks from HA's history of the box's scale.
 */
import { router } from 'expo-router';
import { LucideSparkles, LucideVideo } from 'lucide-react-native';
import { Card, Text } from 'panelui-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { deviceIdOf, useAddon } from '../../addon/store';
import type { TimelineSession } from '../../addon/types';
import type { PkDevice } from '../../ha/petkit';
import { dailySeries } from '../../ha/history';
import { useHA } from '../../ha/store';
import { ChartCard, DailyLine, shortDate } from '../charts';
import { Section } from '../screen';
import { hhmm, isoDay, subtitleOf, titleOf } from '../timeline/present';

export function LitterPanel({ device }: { device: PkDevice }) {
  const { t, i18n } = useTranslation();
  const { ws } = useHA();
  const { status, device: fetchDevice, loadDay } = useAddon();
  const id = deviceIdOf(device);
  const [live, setLive] = useState(false);
  const [cleanings, setCleanings] = useState<TimelineSession[] | null>(null);
  const [weights, setWeights] = useState<{ label: string; kg: number | null }[] | null>(null);
  const [primary, primaryFg, info] = useCSSVariable([
    '--color-primary',
    '--color-primary-foreground',
    '--color-info',
  ]) as string[];
  const weightId = device.byKey.litter_weight;

  useEffect(() => {
    if (id === null || status !== 'ready') return;
    void fetchDevice(id)
      .then((d) => setLive(!!d.streams?.rtsp))
      .catch(() => setLive(false));
    void loadDay(isoDay(new Date()), 'cleaning')
      .then((d) => setCleanings(d.sessions.filter((s) => s.device_id === id)))
      .catch(() => setCleanings([]));
  }, [id, status, fetchDevice, loadDay]);

  useEffect(() => {
    if (!weightId) return;
    void dailySeries(ws, weightId, 30, 'last')
      .then((s) => setWeights(s.map((p) => ({ label: shortDate(p.date), kg: p.value === null ? null : p.value / 1000 }))))
      .catch(() => setWeights([]));
  }, [ws, weightId]);

  const lastKg = weights?.filter((w) => w.kg !== null).at(-1)?.kg;

  return (
    <>
      {live && id !== null ? (
        <Pressable
          onPress={() => router.push({ pathname: '/live/[id]', params: { id: String(id), name: device.name } })}
          className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5"
          style={{ backgroundColor: primary }}
          accessibilityRole="button"
        >
          <LucideVideo size={20} color={primaryFg} />
          <Text weight="semibold" className="flex-1 text-primary-foreground">
            {t('live.open')}
          </Text>
          <View className="h-2 w-2 rounded-full bg-red-500" />
          <Text size="sm" weight="semibold" className="text-primary-foreground">
            LIVE
          </Text>
        </Pressable>
      ) : null}

      {cleanings && cleanings.length ? (
        <Section title={t('litter.cleaningsToday', { n: cleanings.length })}>
          <Card>
            {cleanings.map((s, i) => (
              <View key={s.id} className={`flex-row items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-border' : ''}`}>
                <View
                  className="h-8 w-8 items-center justify-center rounded-full"
                  style={{ backgroundColor: info ? `${info}22` : undefined }}
                >
                  <LucideSparkles size={15} color={info} />
                </View>
                <Text weight="semibold" className="w-14">
                  {hhmm(s.display_ts ?? s.ts)}
                </Text>
                <Text className="flex-1" muted numberOfLines={1}>
                  {subtitleOf(s) ?? titleOf(s)}
                </Text>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {weights && weights.filter((w) => w.kg !== null).length >= 2 ? (
        <ChartCard
          title={t('litter.weightChart')}
          value={lastKg != null ? `${(i18n.language === 'de' ? lastKg.toFixed(1).replace('.', ',') : lastKg.toFixed(1))} kg` : undefined}
          caption={t('litter.weightCaption')}
        >
          <DailyLine data={weights} dataKey="kg" />
        </ChartCard>
      ) : null}
    </>
  );
}
