/**
 * The day's clips as one compact strip above the list: a round still per
 * recording, the time under it and the cat in its corner. The counts that
 * used to sit here as a card live in the filter sheet and the week strip's
 * dots now, so the top of the timeline stays short.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { LucidePlay } from 'lucide-react-native';
import { Text } from 'panelui-native';
import { Pressable, ScrollView, View } from 'react-native';
import { useAddon } from '../../addon/store';
import type { TimelineDay } from '../../addon/types';
import { PetAvatar } from '../pet-avatar';
import { hhmm, thumbPath, titleOf } from './present';

const SIZE = 68;

export function Highlights({ day }: { day: TimelineDay }) {
  const { thumb } = useAddon();
  const clips = day.sessions.filter((s) => s.media?.highlight_url || s.media?.playback_url);
  if (clips.length < 2) return null;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 px-1">
      {clips.map((s) => {
        const still = thumb(thumbPath(s.media));
        return (
          <Pressable
            key={s.id}
            onPress={() => router.push({ pathname: '/event/[id]', params: { id: String(s.id) } })}
            className="items-center gap-1"
            accessibilityRole="button"
            accessibilityLabel={`${hhmm(s.display_ts ?? s.ts)} ${titleOf(s)}`}
          >
            <View style={{ width: SIZE, height: SIZE }}>
              <View className="h-full w-full overflow-hidden rounded-full border-2 border-primary bg-secondary">
                {still ? (
                  <Image source={still} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
                ) : null}
                <View className="absolute inset-0 items-center justify-center">
                  <View className="h-6 w-6 items-center justify-center rounded-full bg-black/45">
                    <LucidePlay size={11} color="#FFFFFF" fill="#FFFFFF" />
                  </View>
                </View>
              </View>
              {s.pet_id != null ? (
                <View className="absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-background">
                  <PetAvatar petId={s.pet_id} size={22} ring={false} />
                </View>
              ) : null}
            </View>
            <Text size="xs" muted>
              {hhmm(s.display_ts ?? s.ts)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
