import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { LucideCamera } from 'lucide-react-native';
import { Alert, Button, Card, EmptyState, Spinner, Text, toast } from 'panelui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionSheetIOS, Alert as RNAlert, Platform, Pressable, View } from 'react-native';
import { petIdOf, useAddon } from '../../addon/store';
import { PetAvatar } from '../../components/pet-avatar';
import { EntitySections } from '../../components/entity-sections';
import { PET_FLAGS } from '../../components/pet-card';
import { Screen, Section } from '../../components/screen';
import type { PkDevice } from '../../ha/petkit';
import { useDevice, useHA } from '../../ha/store';
import { formatState } from '../../lib/format';
import { useCSSVariable } from 'uniwind';

/** Pet sensors shown as tiles (`ha/entities/pet.py`); labels under `pet.tiles.<key>`. */
const TILES = [
  'visits_today',
  'visits_24h',
  'usual_visits',
  'weight_7d',
  'weight_change',
  'last_visit_weight',
  'last_visit_duration',
  'last_device_used',
  // From the litter box's own waste analysis (T5, Urine pH Detection on);
  // a tile appears only once HA has the sensor.
  'urine_clumps_today',
  'soft_stools_7d',
  'hard_stools_7d',
] as const;

export default function PetScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pet = useDevice(id);
  if (!pet) {
    return (
      <Screen withHeader>
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('pet.notFound')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen withHeader>
      <Stack.Screen options={{ title: pet.name }} />
      <PetBody pet={pet} />
    </Screen>
  );
}

function PetBody({ pet }: { pet: PkDevice }) {
  const { t } = useTranslation();
  const { states } = useHA();
  const v = (key: string) => {
    const eid = pet.byKey[key];
    return eid ? states[eid] : undefined;
  };
  const flags = PET_FLAGS.filter((k) => v(k)?.state === 'on');
  const known = new Set<string>([...TILES, ...PET_FLAGS, 'last_visit']);
  const rest = { ...pet, entities: pet.entities.filter((e) => !known.has(e.key)) };

  return (
    <>
      <View className="items-center gap-2 py-4">
        <AvatarPicker pet={pet} flagged={flags.length > 0} />
        <Text size="2xl" weight="bold">
          {pet.name}
        </Text>
        <Text muted>{t('pet.lastVisit', { when: formatState(v('last_visit')) })}</Text>
        {petIdOf(pet) !== null ? (
          <Button
            size="sm"
            variant="outline"
            className="mt-1 rounded-full"
            onPress={() => router.navigate({ pathname: '/timeline', params: { pet: String(petIdOf(pet)) } })}
          >
            {t('pet.showTimeline')}
          </Button>
        ) : null}
      </View>

      {flags.map((k) => (
        <Alert key={k} variant="warning">
          <Alert.Content>
            <Alert.Title>{t(`pet.flags.${k}`)}</Alert.Title>
            <Alert.Description>{t('pet.flagBody', { name: pet.name })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ))}

      <Section title={t('pet.overview')}>
        <View className="flex-row flex-wrap gap-3">
          {TILES.filter((k) => pet.byKey[k]).map((k) => (
            <Card key={k} className="min-w-[46%] flex-1 gap-1 p-4">
              <Text size="xs" muted>
                {t(`pet.tiles.${k}`)}
              </Text>
              <Text size="lg" weight="semibold">
                {formatState(v(k))}
              </Text>
            </Card>
          ))}
        </View>
      </Section>

      {rest.entities.length ? <EntitySections device={rest} /> : null}
    </>
  );
}

/**
 * The profile picture, tappable: take a photo, pick one, or remove it. It is
 * stored by the add-on apart from the recognition photos, so choosing a nice
 * full-body shot here never changes what a device matches against.
 */
function AvatarPicker({ pet, flagged }: { pet: PkDevice; flagged: boolean }) {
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
      <PetAvatar petId={id} size={120} flagged={flagged} />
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
