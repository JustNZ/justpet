/**
 * A camera's live picture, full screen. go2rtc's HLS for this one device,
 * through the add-on and HA Ingress (`api/devices/{id}/live/...`), so it plays
 * wherever HA is reachable -- not only on the home network.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { LucideX } from 'lucide-react-native';
import { Text } from 'panelui-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAddon } from '../../addon/store';

export default function Live() {
  const { t } = useTranslation();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { liveSource } = useAddon();
  const src = liveSource(Number(id));
  const [failed, setFailed] = useState(false);

  const player = useVideoPlayer(src ? { uri: src.uri, headers: src.headers } : null, (p) => {
    p.muted = true;
    p.play();
  });

  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => setFailed(status === 'error'));
    return () => sub.remove();
  }, [player]);

  return (
    <View className="flex-1 items-center justify-center bg-black">
      {/* A full-screen modal cannot be swiped away and, as the first screen of
          its own stack, gets no back button: the way out has to be drawn. */}
      <Stack.Screen
        options={{
          title: name ? `${name} · Live` : 'Live',
          headerLeft: () => (
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              accessibilityRole="button"
              accessibilityLabel={t('live.close')}
              hitSlop={12}
              className="h-9 w-9 items-center justify-center rounded-full bg-black/40"
            >
              <LucideX size={20} color="#FFFFFF" />
            </Pressable>
          ),
        }}
      />
      {src && !failed ? (
        <VideoView
          player={player}
          style={{ width: '100%', aspectRatio: 1 }}
          contentFit="contain"
          nativeControls
          allowsPictureInPicture
        />
      ) : (
        <Text className="px-8 text-center text-white">{t('live.unavailable')}</Text>
      )}
    </View>
  );
}
