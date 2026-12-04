/**
 * One episode on the timeline: the time on the rail, then a card with the
 * kind's icon, who and what, its facts, and the recording's still with a play
 * badge when there is video.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { LucidePlay } from 'lucide-react-native';
import { Badge, Text } from 'panelui-native';
import { Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { useAddon } from '../../addon/store';
import type { TimelineSession } from '../../addon/types';
import { PetAvatar } from '../pet-avatar';
import { facts, hasVideo, hhmm, kindOf, subtitleOf, thumbPath, titleOf, TONE_VAR } from './present';

export function SessionCard({ s, last }: { s: TimelineSession; last: boolean }) {
  const { thumb } = useAddon();
  const k = kindOf(s);
  const [tone, rail] = useCSSVariable([TONE_VAR[k.tone], '--color-border']) as string[];
  const still = thumb(thumbPath(s.media));
  const video = hasVideo(s.media);
  const Icon = k.icon;
  const sub = subtitleOf(s);
  const f = facts(s);

  return (
    <View className="flex-row gap-3">
      {/* time and rail */}
      <View className="w-12 items-center">
        <Text size="xs" weight="semibold" muted className="pt-4">
          {hhmm(s.display_ts ?? s.ts)}
        </Text>
        {!last ? <View className="mt-2 w-px flex-1" style={{ backgroundColor: rail }} /> : null}
      </View>

      <Pressable
        className="mb-3 flex-1 flex-row gap-3 rounded-2xl border border-border bg-card p-3"
        onPress={() => router.push({ pathname: '/event/[id]', params: { id: String(s.id) } })}
        accessibilityRole="button"
        accessibilityLabel={`${hhmm(s.display_ts ?? s.ts)} ${titleOf(s)}`}
      >
        <View className="flex-1 gap-1.5">
          <View className="flex-row items-center gap-2">
            {s.pet_id != null && (s.kind === 'visit' || s.kind === 'pet') ? (
              <PetAvatar petId={s.pet_id} size={28} ring={false} />
            ) : (
              <View
                className="h-7 w-7 items-center justify-center rounded-full"
                style={{ backgroundColor: `${tone}22` }}
              >
                <Icon size={15} color={tone} />
              </View>
            )}
            <Text weight="semibold" className="flex-1" numberOfLines={2}>
              {titleOf(s)}
            </Text>
          </View>
          {sub ? (
            <Text size="sm" muted numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
          <Text size="xs" muted numberOfLines={1}>
            {[s.device_name, ...f].filter(Boolean).join(' · ')}
          </Text>
          {s.bits.length ? (
            <View className="flex-row flex-wrap gap-1">
              {s.bits.map((b) => (
                <Badge key={b} size="sm" variant="secondary">
                  {b}
                </Badge>
              ))}
            </View>
          ) : null}
        </View>

        {still ? (
          <View className="h-20 w-24 overflow-hidden rounded-xl bg-secondary">
            <Image source={still} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
            {video ? (
              <View className="absolute inset-0 items-center justify-center">
                <View className="h-8 w-8 items-center justify-center rounded-full bg-black/45">
                  {/* white on a dark scrim over a photo, whatever the theme */}
                  <LucidePlay size={14} color="#FFFFFF" fill="#FFFFFF" />
                </View>
              </View>
            ) : null}
          </View>
        ) : s.media?.video_pending ? (
          <View className="h-20 w-24 items-center justify-center rounded-xl bg-secondary">
            <Text size="xs" muted className="text-center">
              …
            </Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
