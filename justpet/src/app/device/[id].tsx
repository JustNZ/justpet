import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Badge, EmptyState, Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { DeviceArt } from '../../components/art/device-art';
import { FeederPanel } from '../../components/device/feeder-panel';
import { FountainPanel } from '../../components/device/fountain-panel';
import { LitterPanel } from '../../components/device/litter-panel';
import { EntitySections } from '../../components/entity-sections';
import { Screen } from '../../components/screen';
import { StatTiles, TONE_TEXT } from '../../components/stat-tiles';
import { useSummary } from '../../devices/summary';
import type { PkDevice } from '../../ha/petkit';
import { useDevice } from '../../ha/store';
import { ActionButton } from '../../components/action-button';
import { useAction } from '../../hooks/use-action';

export default function DeviceScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const device = useDevice(id);

  if (!device) {
    return (
      <Screen withHeader>
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('device.notFound')}</EmptyState.Title>
          </EmptyState.Header>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen withHeader>
      <Stack.Screen options={{ title: device.name, headerTransparent: true }} />
      <DeviceBody device={device} />
    </Screen>
  );
}

function DeviceBody({ device }: { device: PkDevice }) {
  const { t } = useTranslation();
  const s = useSummary(device);
  const { busy, done, run } = useAction();
  const [top, bottom] = useCSSVariable(['--color-secondary', '--color-background']) as string[];

  // Everything the hero, tiles and buttons already show is left out below.
  const shown = new Set([
    ...s.covered,
    ...[s.primary, ...s.secondary].filter(Boolean).map((a) => a!.entityId),
  ]);
  const rest = {
    ...device,
    entities: device.entities.filter((e) => !shown.has(e.key) && !shown.has(e.entityId)),
  };

  return (
    <>
      <View className="-mx-5 items-center overflow-hidden rounded-b-[36px] pb-4 pt-2" style={{ marginTop: -10 }}>
        {/* className does not reach LinearGradient, so it only paints the background. */}
        <LinearGradient colors={[top ?? 'transparent', bottom ?? 'transparent']} style={StyleSheet.absoluteFill} />
        <DeviceArt device={device} size={260} />
        <View className="items-center gap-1.5 px-6">
          <Text size="2xl" weight="bold" className="text-center">
            {device.name}
          </Text>
          <View className="flex-row items-center gap-2">
            <Text size="sm" muted>
              {t(`kinds.${device.kind}`)} · {device.model}
            </Text>
            {s.online === false ? <Badge variant="destructive">{t('common.offline')}</Badge> : null}
          </View>
          <Text className={`text-center ${TONE_TEXT[s.tone]}`}>{s.headline}</Text>
        </View>
      </View>

      <StatTiles stats={s.stats} />

      {s.primary ? (
        <ActionButton
          action={s.primary}
          busy={busy}
          done={done}
          onRun={run}
          size="lg"
          className="rounded-full"
          disabled={s.online === false}
        />
      ) : null}

      {s.secondary.length ? (
        <View className="flex-row flex-wrap gap-2">
          {s.secondary.map((a) => (
            <ActionButton
              key={a.key}
              action={a}
              busy={busy}
              done={done}
              onRun={run}
              fill
              size="sm"
              variant="outline"
              className="rounded-full"
              disabled={s.online === false}
            />
          ))}
        </View>
      ) : null}

      {device.kind === 'feeder' ? <FeederPanel device={device} /> : null}
      {device.kind === 'litter' ? <LitterPanel device={device} /> : null}
      {device.kind === 'fountain' ? <FountainPanel device={device} /> : null}

      <EntitySections device={rest} />
    </>
  );
}
