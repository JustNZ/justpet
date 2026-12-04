import { Image } from 'expo-image';
import { Text } from 'panelui-native';
import { View } from 'react-native';
import { useAddon } from '../addon/store';
import { initials, petColor } from '../lib/names';
import { DeviceIcon } from './device-icon';

/**
 * A pet: her profile picture from the add-on (through Ingress), or -- until
 * she has one -- her initial on her own colour (`petColor`), the same colour
 * her charts and timeline marks use. The cat icon is left only for a pet the
 * add-on does not know. `flagged` rings it amber with a badge: one of the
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
  const { avatarOf, pets } = useAddon();
  const src = avatarOf(petId);
  const pet = pets.find((p) => p.id === petId);
  const color = petColor(petId);
  const border = ring ? Math.max(2, Math.round(size / 27)) : 0;

  return (
    <View style={{ width: size, height: size }}>
      <View
        className={`h-full w-full items-center justify-center overflow-hidden rounded-full ${
          ring && flagged ? 'border-warning' : ''
        }`}
        style={{
          borderWidth: border,
          borderColor: ring && !flagged ? `${color}88` : undefined,
          backgroundColor: src ? undefined : pet ? `${color}2E` : undefined,
        }}
      >
        {src ? (
          <Image
            source={src}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
            transition={150}
            recyclingKey={src.uri}
          />
        ) : pet ? (
          <Text weight="bold" style={{ color, fontSize: size * 0.4, lineHeight: size * 0.5 }}>
            {initials(pet.name)}
          </Text>
        ) : (
          <View className="h-full w-full items-center justify-center bg-secondary">
            <DeviceIcon kind="pet" size={size * 0.42} />
          </View>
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
