/**
 * The Live Activity for a device at work: a litter box that is cleaning (or
 * counting down to its automatic clean after a visit), a feeder serving a
 * meal. Lock screen banner plus the Dynamic Island.
 *
 * Same rules as the widget (`today-widget.tsx`): the layout runs in the
 * extension, sees only its props and Expo UI, and every word arrives
 * translated. Times travel as epoch ms, because props cross as JSON.
 *
 * It shows the device itself -- the app's own illustration, copied into the
 * App Group (`widgets/images.ts`) -- and the clock, large and white: the time
 * left until the automatic clean, or how long the run has been going.
 * SwiftUI's timer text ticks on its own, without the app. Colour is kept for
 * the one thing that moves, the progress bar.
 *
 * There is no push channel for these: the app starts, updates and ends them
 * while it runs (`widgets/sync.tsx`), and each carries a stale date so iOS
 * greys out one the app could not finish.
 */
import { HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  aspectRatio,
  font,
  foregroundStyle,
  frame,
  labelsHidden,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  progressViewStyle,
  renderingMode,
  resizable,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

export interface DeviceRunProps {
  kind: 'litter' | 'feeder';
  /** The device's name in HA. */
  name: string;
  /** What it is doing, translated: "Automatic clean", "Serving a meal". */
  line: string;
  /** Under the clock, translated: "until it starts", "running for". */
  caption: string;
  /** Counting down to this (epoch ms) -- the automatic clean -- or null while it works. */
  until: number | null;
  /** When the current phase began (epoch ms). */
  since: number;
  done: boolean;
  /** The device's picture in the App Group (file URI); '' before it is installed. */
  image: string;
  /** The same picture at 72 px, for the compact island. */
  imageSmall: string;
}

const DeviceRun = (props: DeviceRunProps, env: LiveActivityEnvironment) => {
  'widget';
  const accent = '#2DD4BF';
  const muted = env.isLuminanceReduced ? '#6B7280' : '#8E8E93';
  const symbol = props.done ? 'checkmark.circle.fill' : props.kind === 'feeder' ? 'fork.knife' : 'sparkles';
  // A countdown runs to the clean; a run counts up from its start.
  const range = props.until
    ? { lower: new Date(props.since), upper: new Date(props.until) }
    : { lower: new Date(props.since), upper: new Date(props.since + 3600000) };

  const device = (size: number) =>
    props.image ? (
      <Image
        uiImage={props.image}
        modifiers={[
          renderingMode('original'),
          resizable(),
          aspectRatio({ contentMode: 'fit' }),
          frame({ width: size, height: size }),
        ]}
      />
    ) : (
      <Image systemName={symbol} size={size * 0.5} color="#FFFFFF" modifiers={[frame({ width: size, height: size })]} />
    );
  const glyph = (
    <Image
      systemName={props.done ? 'checkmark' : props.kind === 'feeder' ? 'fork.knife' : props.until ? 'hourglass' : 'sparkles'}
      size={14}
      color={props.done ? '#34C759' : accent}
    />
  );
  // The compact island needs its own small file: a large one renders there
  // as a grey placeholder.
  const small = (size: number) =>
    props.imageSmall ? (
      <Image
        uiImage={props.imageSmall}
        modifiers={[renderingMode('original'), resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: size, height: size })]}
      />
    ) : (
      glyph
    );
  const clock = (size: number, width: number, color: string) => (
    <Text
      timerInterval={range}
      countsDown={!!props.until}
      modifiers={[
        font({ size, weight: 'semibold', design: 'rounded' }),
        monospacedDigit(),
        foregroundStyle(color),
        multilineTextAlignment('trailing'),
        frame({ width, alignment: 'trailing' }),
      ]}
    />
  );
  const bar = props.until ? (
    <ProgressView
      timerInterval={range}
      countsDown={false}
      modifiers={[progressViewStyle('linear'), labelsHidden(), tint(accent)]}
    />
  ) : null;
  const words = (size: number, lines: number) => (
    <VStack alignment="leading" spacing={1}>
      <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(muted), lineLimit(1)]}>{props.name}</Text>
      <HStack spacing={5}>
        {props.done ? <Image systemName="checkmark.circle.fill" size={size * 0.9} color="#34C759" /> : null}
        <Text modifiers={[font({ size, weight: 'semibold' }), foregroundStyle('#FFFFFF'), lineLimit(lines)]}>
          {props.line}
        </Text>
      </HStack>
    </VStack>
  );
  const clockBlock = (size: number) =>
    props.done ? null : (
      <VStack alignment="trailing" spacing={0}>
        {clock(size, size * 2.8, '#FFFFFF')}
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{props.caption}</Text>
      </VStack>
    );

  return {
    banner: (
      <VStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#111315')]}>
        <HStack spacing={14}>
          {device(56)}
          {words(17, 2)}
          <Spacer />
          {clockBlock(30)}
        </HStack>
        {bar}
      </VStack>
    ),
    compactLeading: small(24),
    compactTrailing: props.done ? <Image systemName="checkmark" size={13} color="#34C759" /> : clock(14, 40, accent),
    minimal: small(22),
    // The island is narrow at the top (the camera sits between leading and
    // trailing), so the words go in the full-width bottom row.
    expandedLeading: <HStack modifiers={[padding({ leading: 4, top: 2 })]}>{device(52)}</HStack>,
    expandedTrailing: props.done ? null : (
      <HStack modifiers={[padding({ trailing: 4, top: 8 })]}>{clock(28, 84, '#FFFFFF')}</HStack>
    ),
    expandedBottom: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ horizontal: 8, top: 2 })]}>
        <HStack>
          {words(16, 1)}
          <Spacer />
          {props.done ? null : (
            <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{props.caption}</Text>
          )}
        </HStack>
        {bar}
      </VStack>
    ),
  };
};

export const deviceRun = createLiveActivity<DeviceRunProps>('DeviceRun', DeviceRun);

export default deviceRun;
