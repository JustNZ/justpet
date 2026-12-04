import { Image } from 'expo-image';
import { Text } from 'panelui-native';
import { View } from 'react-native';
import { useAddon } from '../addon/store';
import { DeviceIcon } from './device-icon';

/**
 * A pet's profile picture from the add-on (through Ingress), or the cat icon
 * when she has none yet. `flagged` rings it amber with a badge -- one of the
 * add-on's health signs is up.
 */
export function PetAvatar({
  petId,
  size = 80,
  flagged = false,
  ring = true,
}: {
  petId: number | null;
  size?: number;
  flagged?: boolean;
  ring?: boolean;
}) {
  const { avatarOf } = useAddon();
  const src = avatarOf(petId);
  const border = ring ? Math.max(2, Math.round(size / 27)) : 0;

  return (
    <View style={{ width: size, height: size }}>
      <View
        className={`h-full w-full items-center justify-center overflow-hidden rounded-full bg-secondary ${
          ring ? (flagged ? 'border-warning' : 'border-primary/40') : ''
        }`}
        style={{ borderWidth: border }}
      >
        {src ? (
          <Image
            source={src}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
            transition={150}
            recyclingKey={src.uri}
          />
        ) : (
          <DeviceIcon kind="pet" size={size * 0.42} />
        )}
      </View>
      {flagged ? (
        <View
          className="absolute -right-0.5 -top-0.5 items-center justify-center rounded-full bg-warning"
          style={{ width: size / 4, height: size / 4, minWidth: 16, minHeight: 16 }}
        >
          <Text size="xs" weight="bold" className="text-white">
            !
          </Text>
        </View>
      ) : null}
    </View>
  );
}
