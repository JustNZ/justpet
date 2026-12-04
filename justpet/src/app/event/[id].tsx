/**
 * One episode: its recording, its stills, its facts, the owner's "who was
 * this?", and the steps the device reported along the way.
 *
 * Recordings come in up to three cuts (`web/api/media.py`): the short event
 * clip, the full recording once its chunks are stitched, and the timelapse.
 * The clip is ready first, so it plays first.
 */
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Badge, Card, EmptyState, Item, Spinner, Text, toast } from 'panelui-native';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useAddon } from '../../addon/store';
import type { EventDetail, TimelineSession } from '../../addon/types';
import { PetAvatar } from '../../components/pet-avatar';
import { Screen, Section } from '../../components/screen';
import { dayLabel, duration, hhmm, isoDay, kilos, subtitleOf, titleOf } from '../../components/timeline/present';

type Cut = 'highlight' | 'playback' | 'preview';

function Player({ uri, headers }: { uri: string; headers: Record<string, string> }) {
  const player = useVideoPlayer({ uri, headers }, (p) => {
    p.loop = true;
    p.muted = false;
    p.play();
  });
  useEffect(() => {
    player.replace({ uri, headers });
    player.play();
  }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <VideoView
      player={player}
      style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' }}
      contentFit="contain"
      nativeControls
      allowsPictureInPicture
    />
  );
}

function Recording({ s }: { s: TimelineSession }) {
  const { t } = useTranslation();
  const { source, thumb } = useAddon();
  const cuts = (
    [
      ['highlight', s.media.highlight_url],
      ['playback', s.media.playback_url],
      ['preview', s.media.preview_url],
    ] as [Cut, string | null][]
  ).filter(([, url]) => !!url);
  const [cut, setCut] = useState<Cut | null>(cuts[0]?.[0] ?? null);
  const current = cuts.find(([c]) => c === cut) ?? cuts[0];
  const src = current ? source(current[1]) : null;
  const still = thumb(s.media.snapshot_url);

  if (src) {
    return (
      <View className="gap-2">
        <View className="-mx-5 overflow-hidden bg-black">
          <Player uri={src.uri} headers={src.headers} />
        </View>
        {cuts.length > 1 ? (
          <View className="flex-row gap-2">
            {cuts.map(([c]) => (
              <Pressable
                key={c}
                onPress={() => setCut(c)}
                className={`flex-1 items-center rounded-full border py-2 ${
                  c === current?.[0] ? 'border-primary bg-primary' : 'border-border bg-card'
                }`}
              >
                <Text
                  size="sm"
                  weight="medium"
                  className={c === current?.[0] ? 'text-primary-foreground' : 'text-foreground'}
                >
                  {t(`event.cuts.${c}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {s.media.video_pending && !s.media.playback_url ? (
          <Text size="xs" muted className="text-center">
            {t('event.fullPending')}
          </Text>
        ) : null}
      </View>
    );
  }
  if (s.media.video_pending) {
    return (
      <View className="-mx-5 items-center justify-center gap-2 bg-secondary" style={{ aspectRatio: 16 / 9 }}>
        {still ? (
          <Image source={still} style={{ position: 'absolute', inset: 0, opacity: 0.35 }} contentFit="cover" />
        ) : null}
        <Spinner />
        <Text size="sm" muted>
          {t('event.pending')}
        </Text>
      </View>
    );
  }
  return null;
}

function Stills({ s }: { s: TimelineSession }) {
  const { t } = useTranslation();
  const { source, thumb } = useAddon();
  const [open, setOpen] = useState<string | null>(null);
  const hasVideo = !!(s.media.highlight_url || s.media.playback_url || s.media.preview_url);
  const items: [string, string][] = [
    ...(s.media.poster_url && !hasVideo ? [[s.media.poster_url, t('event.snapshot')] as [string, string]] : []),
    ...s.media.waste.map((w) => [w, t('event.waste')] as [string, string]),
    ...s.media.health.map((h) => [h, t('event.health')] as [string, string]),
  ];
  if (!items.length) return null;
  const big = open ? source(open) : null;

  return (
    <Section title={t('event.pictures')}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {items.map(([rel, label]) => {
          const src = thumb(rel);
          return src ? (
            <Pressable key={rel} onPress={() => setOpen(rel)} className="gap-1">
              <View className="h-28 w-40 overflow-hidden rounded-xl bg-secondary">
                <Image source={src} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
              </View>
              <Text size="xs" muted>
                {label}
              </Text>
            </Pressable>
          ) : null;
        })}
      </ScrollView>
      <Modal visible={!!big} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        <Pressable className="flex-1 items-center justify-center bg-black/95" onPress={() => setOpen(null)}>
          {big ? <Image source={big} style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}
        </Pressable>
      </Modal>
    </Section>
  );
}

function WhoWasIt({ s, onChange }: { s: TimelineSession; onChange: (petId: number | null) => void }) {
  const { t } = useTranslation();
  const { pets, assignPet } = useAddon();
  const [busy, setBusy] = useState(false);
  if (!pets.length || (s.kind !== 'visit' && s.kind !== 'pet')) return null;

  const pick = async (petId: number | null) => {
    if (busy || petId === s.pet_id) return;
    setBusy(true);
    try {
      await assignPet(s.id, petId);
      onChange(petId);
      toast.show({ variant: 'success', label: t('event.assigned') });
    } catch (e) {
      toast.show({ variant: 'destructive', label: t('common.failed'), description: String((e as Error).message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t('event.whoWasIt')}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 px-1">
        {pets.map((p) => {
          const active = s.pet_id === p.id;
          return (
            <Pressable
              key={p.id}
              onPress={() => void pick(p.id)}
              className={`w-20 items-center gap-1 ${busy ? 'opacity-50' : ''}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <View className={`rounded-full border-[3px] ${active ? 'border-primary' : 'border-transparent'}`}>
                <PetAvatar petId={p.id} size={56} ring={false} />
              </View>
              <Text size="sm" weight={active ? 'semibold' : 'normal'} numberOfLines={1}>
                {p.name}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => void pick(null)}
          className={`w-20 items-center gap-1 ${busy ? 'opacity-50' : ''}`}
          accessibilityRole="button"
          accessibilityState={{ selected: s.pet_id === null }}
        >
          <View
            className={`h-[62px] w-[62px] items-center justify-center rounded-full border-[3px] bg-secondary ${
              s.pet_id === null ? 'border-primary' : 'border-transparent'
            }`}
          >
            <Text size="lg">?</Text>
          </View>
          <Text size="sm" muted numberOfLines={2} className="text-center">
            {t('event.noneOfMine')}
          </Text>
        </Pressable>
      </ScrollView>
      {s.pet_manual ? (
        <Text size="xs" muted className="px-1">
          {t('event.manualNote')}
        </Text>
      ) : null}
    </Section>
  );
}


/** Fields a T5 appends to `clean_over` when Urine pH Detection is on (ctrl format string). */
const HEALTH_KEYS = ['ph', 'urine_bolus', 'soft_stools', 'hard_stools'] as const;

/**
 * The T5's own urine/stool analysis, and the raw stored messages behind the
 * episode. The analysis fields are read straight from the firmware's
 * `clean_over` format string and have never been captured yet, so they are
 * shown exactly as reported; "Debug info" is there to see what really arrives.
 */
function HealthAndRaw({ s }: { s: TimelineSession }) {
  const { t } = useTranslation();
  const { eventDetail } = useAddon();
  const [details, setDetails] = useState<EventDetail[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ids = [...new Set([s.id, ...s.sub_events.map((e) => e.id)])].slice(0, 16);
    void Promise.all(ids.map((id) => eventDetail(id).catch(() => null))).then((all) => {
      if (!cancelled) setDetails(all.filter(Boolean) as EventDetail[]);
    });
    return () => {
      cancelled = true;
    };
  }, [s.id, s.sub_events, eventDetail]);

  // The add-on reads the analysis off the visit already (`analysis`); the
  // stored reports are the fallback for a session from before it did.
  const fromReports = details?.find((d) => HEALTH_KEYS.some((k) => k in (d.content ?? {})));
  const c: Record<string, unknown> = s.analysis
    ? {
        ph: s.analysis.ph,
        urine_bolus: s.analysis.urine_clumps,
        soft_stools: s.analysis.soft_stools,
        hard_stools: s.analysis.hard_stools,
      }
    : (fromReports?.content ?? {});
  const health = s.analysis ?? fromReports;
  const phReason = details?.map((d) => d.content?.ph_reason).find((v) => v !== undefined);
  const num = (k: string) => (typeof c[k] === 'number' ? (c[k] as number) : null);

  return (
    <>
      {health ? (
        <Section title={t('event.healthTitle')}>
          <Card>
            <Item.Group>
              {[
                ['urine_bolus', t('event.health_urine'), num('urine_bolus') ?? '–'],
                ['soft_stools', t('event.health_soft'), num('soft_stools') ?? '–'],
                ['hard_stools', t('event.health_hard'), num('hard_stools') ?? '–'],
                ['ph', t('event.health_ph'), num('ph') !== null ? num('ph')!.toFixed(1) : '–'],
              ].map(([k, label, value], i) => (
                <View key={k as string}>
                  {i > 0 ? <Item.Separator /> : null}
                  <Item size="sm">
                    <Item.Content>
                      <Item.Title>{label as string}</Item.Title>
                    </Item.Content>
                    <Item.Actions>
                      <Text muted size="sm">
                        {String(value)}
                      </Text>
                    </Item.Actions>
                  </Item>
                </View>
              ))}
            </Item.Group>
          </Card>
          <Text size="xs" muted className="px-1">
            {t('event.healthNote')}
          </Text>
        </Section>
      ) : phReason !== undefined ? (
        <Text size="xs" muted className="px-1">
          {t('event.healthNone', { reason: String(phReason) })}
        </Text>
      ) : null}

      <Pressable onPress={() => setOpen((o) => !o)} className="items-center py-2">
        <Text size="sm" muted>
          {open ? t('event.hideRaw') : t('event.showRaw', { n: details?.length ?? 0 })}
        </Text>
      </Pressable>
      {open && details
        ? details.map((d) => (
            <Card key={d.event.id} className="gap-1 p-3">
              <Text size="xs" weight="semibold">
                {`#${d.event.id} · ${d.event.event_type} · ${d.event.label}`}
              </Text>
              <Text size="xs" muted selectable style={{ fontFamily: 'Menlo' }}>
                {JSON.stringify(d.content, null, 1)}
              </Text>
            </Card>
          ))
        : null}
    </>
  );
}

export default function EventScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAddon();
  const initial = session(Number(id));
  const [s, setS] = useState<TimelineSession | undefined>(initial);
  const [showDetail, setShowDetail] = useState(false);

  const steps = useMemo(
    () => (s?.sub_events ?? []).filter((e) => showDetail || !e.detail).sort((a, b) => a.ts - b.ts),
    [s, showDetail],
  );
  const hidden = (s?.sub_events ?? []).filter((e) => e.detail).length;

  if (!s) {
    return (
      <Screen withHeader>
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('event.notFound')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      </Screen>
    );
  }

  const when = s.display_ts ?? s.ts;
  const day = isoDay(new Date(when * 1000));
  const sub = subtitleOf(s);

  return (
    <Screen withHeader>
      <Stack.Screen options={{ title: hhmm(when) }} />
      <Recording s={s} />

      <View className="gap-1">
        <Text size="2xl" weight="bold">
          {titleOf(s)}
        </Text>
        {sub ? <Text muted>{sub}</Text> : null}
        {s.bits.length ? (
          <View className="flex-row flex-wrap gap-1.5 pt-1">
            {s.bits.map((b) => (
              <Badge key={b} variant="secondary">
                {b}
              </Badge>
            ))}
          </View>
        ) : null}
      </View>

      <Card>
        <Item.Group>
          <Item size="sm">
            <Item.Content>
              <Item.Title>{t('event.time')}</Item.Title>
            </Item.Content>
            <Item.Actions>
              <Text muted size="sm">{`${dayLabel(day)}, ${hhmm(when, true)}`}</Text>
            </Item.Actions>
          </Item>
          <Item.Separator />
          <Item size="sm">
            <Item.Content>
              <Item.Title>{t('event.device')}</Item.Title>
            </Item.Content>
            <Item.Actions>
              <Text muted size="sm">
                {s.device_name || '–'}
              </Text>
            </Item.Actions>
          </Item>
          {s.duration_sec != null ? (
            <>
              <Item.Separator />
              <Item size="sm">
                <Item.Content>
                  <Item.Title>{t('event.duration')}</Item.Title>
                </Item.Content>
                <Item.Actions>
                  <Text muted size="sm">
                    {duration(s.duration_sec)}
                  </Text>
                </Item.Actions>
              </Item>
            </>
          ) : null}
          {s.weight != null && s.weight > 0 ? (
            <>
              <Item.Separator />
              <Item size="sm">
                <Item.Content>
                  <Item.Title>{t('event.weight')}</Item.Title>
                </Item.Content>
                <Item.Actions>
                  <Text muted size="sm">
                    {kilos(s.weight)}
                  </Text>
                </Item.Actions>
              </Item>
            </>
          ) : null}
        </Item.Group>
      </Card>

      <WhoWasIt
        s={s}
        onChange={(petId) => setS(session(s.id) ?? { ...s, pet_id: petId, pet_manual: true })}
      />

      <Stills s={s} />

      <HealthAndRaw s={s} />

      {steps.length || hidden ? (
        <Section title={t('event.steps')}>
          <Card>
            <Item.Group>
              {steps.map((e, i) => (
                <View key={e.id}>
                  {i > 0 ? <Item.Separator /> : null}
                  <Item size="sm">
                    <Item.Content>
                      <Item.Title numberOfLines={2}>{e.label}</Item.Title>
                    </Item.Content>
                    <Item.Actions>
                      <Text muted size="sm">
                        {hhmm(e.ts, true)}
                      </Text>
                    </Item.Actions>
                  </Item>
                </View>
              ))}
            </Item.Group>
          </Card>
          {hidden ? (
            <Pressable onPress={() => setShowDetail((v) => !v)} className="items-center py-2">
              <Text size="sm" muted>
                {showDetail ? t('event.hideDetail') : t('event.showDetail', { n: hidden })}
              </Text>
            </Pressable>
          ) : null}
        </Section>
      ) : null}
    </Screen>
  );
}
