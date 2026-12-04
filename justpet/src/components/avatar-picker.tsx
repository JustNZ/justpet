import * as ImagePicker from 'expo-image-picker';
import { LucideCamera } from 'lucide-react-native';
import { Spinner, toast } from 'panelui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionSheetIOS, Alert as RNAlert, Platform, Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { petIdOf, useAddon } from '../addon/store';
import type { PkDevice } from '../ha/petkit';
import { PetAvatar } from './pet-avatar';

/**
 * The profile picture, tappable: take a photo, pick one, or remove it. It is
 * stored by the add-on apart from the recognition photos, so choosing a nice
 * full-body shot here never changes what a device matches against.
 */
export function AvatarPicker({ pet, flagged, size = 120 }: { pet: PkDevice; flagged: boolean; size?: number }) {
  const { t } = useTranslation();
  const { status, avatarOf, setAvatar, removeAvatar } = useAddon();
  const [busy, setBusy] = useState(false);
  const id = petIdOf(pet);
  const has = !!avatarOf(id);
  const editable = id !== null && status === 'ready';

  const upload = async (from: 'camera' | 'library') => {
    if (id === null) return;
    const perm =
      from === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast.show({ variant: 'warning', label: t('pet.avatar.permission') });
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    };
    const res =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    setBusy(true);
    try {
      await setAvatar(id, res.assets[0].uri);
      toast.show({ variant: 'success', label: t('pet.avatar.saved') });
    } catch (e) {
      toast.show({ variant: 'destructive', label: t('common.failed'), description: String((e as Error).message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (id === null) return;
    setBusy(true);
    try {
      await removeAvatar(id);
    } catch (e) {
      toast.show({ variant: 'destructive', label: t('common.failed'), description: String((e as Error).message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  const choose = () => {
    const options = [t('pet.avatar.camera'), t('pet.avatar.library'), ...(has ? [t('pet.avatar.remove')] : []), t('pet.avatar.cancel')];
    const run = (i: number) => {
      if (i === 0) void upload('camera');
      else if (i === 1) void upload('library');
      else if (has && i === 2) void remove();
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex: options.length - 1,
          destructiveButtonIndex: has ? 2 : undefined,
          title: t('pet.avatar.title', { name: pet.name }),
          message: t('pet.avatar.note'),
        },
        run,
      );
    } else {
      RNAlert.alert(t('pet.avatar.title', { name: pet.name }), t('pet.avatar.note'), [
        ...options.slice(0, -1).map((label, i) => ({ text: label, onPress: () => run(i) })),
        { text: options[options.length - 1], style: 'cancel' as const },
      ]);
    }
  };

  return (
    <Pressable
      onPress={editable ? choose : undefined}
      disabled={!editable || busy}
      accessibilityRole="button"
      accessibilityLabel={t('pet.avatar.title', { name: pet.name })}
    >
      <PetAvatar petId={id} size={size} flagged={flagged} />
      {editable ? (
        <View className="absolute bottom-0 right-0 h-9 w-9 items-center justify-center rounded-full border-2 border-background bg-primary">
          {busy ? <Spinner size="sm" /> : <CameraIcon />}
        </View>
      ) : null}
    </Pressable>
  );
}

function CameraIcon() {
  const fg = useCSSVariable('--color-primary-foreground') as string | undefined;
  return <LucideCamera size={16} color={fg} />;
}
