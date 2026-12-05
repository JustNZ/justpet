/**
 * The Live Activity for a device at work: a litter box that is cleaning (or
 * counting down to its automatic clean after a visit), a feeder serving a
 * meal. Lock screen banner plus the Dynamic Island.
 *
 * Same rules as the widget (`today-widget.tsx`): the layout runs in the
 * extension, sees only its props and Expo UI, and every word arrives
 * translated. Times travel as epoch ms, because props cross as JSON.
 *
 * The clock is the point of it, so it is the largest thing on the banner:
 * the time left until the automatic clean, or how long the run has been
 * going. SwiftUI's timer text ticks on its own, without the app.
 *
 * There is no push channel for these: the app starts, updates and ends them
 * while it runs (`widgets/sync.tsx`), and each carries a stale date so iOS
 * greys out one the app could not finish.
 */
import { HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  background,
  font,
  foregroundStyle,
  frame,
  kerning,
  labelsHidden,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  progressViewStyle,
  shapes,
  textCase,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

export interface DeviceRunProps {
  kind: 'litter' | 'feeder';
  /** The device's name in HA. */
  name: string;
  /** What it is doing, translated: "Cleaning …", "Serving a meal". */
  line: string;
  /** Under the clock, translated: "until cleaning", "running for". */
  caption: string;
  /** Counting down to this (epoch ms) -- the automatic clean -- or null while it works. */
  until: number | null;
  /** When the current phase began (epoch ms). */
  since: number;
  done: boolean;
}

const DeviceRun = (props: DeviceRunProps, env: LiveActivityEnvironment) => {
  'widget';
  const accent = props.done ? '#34C759' : '#2DD4BF';
  const deep = props.done ? '#1F8A3B' : '#0F766E';
  const muted = env.isLuminanceReduced ? '#6B7280' : '#9CA3AF';
  const icon = props.done ? 'checkmark' : props.kind === 'feeder' ? 'fork.knife' : props.until ? 'hourglass' : 'sparkles';
  // A countdown runs to the clean; a run counts up from its start.
  const range = props.until
    ? { lower: new Date(props.since), upper: new Date(props.until) }
    : { lower: new Date(props.since), upper: new Date(props.since + 3600000) };
  const countsDown = !!props.until;

  const tile = (size: number) => (
    <Image
      systemName={icon}
      size={size * 0.46}
      color="#FFFFFF"
      modifiers={[
        frame({ width: size, height: size }),
        background(
          { type: 'linearGradient', colors: [accent, deep], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } },
          shapes.roundedRectangle({ cornerRadius: size * 0.3, roundedCornerStyle: 'continuous' }),
        ),
      ]}
    />
  );
  const dot = (
    <Image
      systemName={icon}
      size={11}
      color="#FFFFFF"
      modifiers={[frame({ width: 22, height: 22 }), background(accent, shapes.circle())]}
    />
  );
  const clock = (size: number, width: number) => (
    <Text
      timerInterval={range}
      countsDown={countsDown}
      modifiers={[
        font({ size, weight: 'bold', design: 'rounded' }),
        monospacedDigit(),
        foregroundStyle(accent),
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
  const eyebrow = (
    <Text
      modifiers={[
        font({ size: 11, weight: 'semibold' }),
        textCase('uppercase'),
        kerning(0.6),
        foregroundStyle(muted),
        lineLimit(1),
      ]}
    >
      {props.name}
    </Text>
  );
  const clockBlock = (size: number) =>
    props.done ? null : (
      <VStack alignment="trailing" spacing={0}>
        {clock(size, size * 2.8)}
        <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(muted), lineLimit(1)]}>
          {props.caption}
        </Text>
      </VStack>
    );

  return {
    banner: (
      <VStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#111315')]}>
        <HStack spacing={12}>
          {tile(48)}
          <VStack alignment="leading" spacing={2}>
            {eyebrow}
            <Text modifiers={[font({ size: 17, weight: 'semibold' }), foregroundStyle('#FFFFFF'), lineLimit(2)]}>
              {props.line}
            </Text>
          </VStack>
          <Spacer />
          {clockBlock(30)}
        </HStack>
        {bar}
      </VStack>
    ),
    compactLeading: dot,
    compactTrailing: props.done ? <Image systemName="checkmark" size={13} color={accent} /> : clock(14, 40),
    minimal: dot,
    // The island is narrow at the top (the camera sits between leading and
    // trailing), so the words go in the full-width bottom row.
    expandedLeading: <HStack modifiers={[padding({ leading: 4, top: 4 })]}>{tile(44)}</HStack>,
    expandedTrailing: props.done ? null : (
      <HStack modifiers={[padding({ trailing: 4, top: 6 })]}>{clock(28, 84)}</HStack>
    ),
    expandedBottom: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ horizontal: 8, top: 4 })]}>
        <HStack>
          <VStack alignment="leading" spacing={2}>
            {eyebrow}
            <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.line}</Text>
          </VStack>
          <Spacer />
          {props.done ? null : (
            <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(muted), lineLimit(1)]}>
              {props.caption}
            </Text>
          )}
        </HStack>
        {bar}
      </VStack>
    ),
  };
};

export const deviceRun = createLiveActivity<DeviceRunProps>('DeviceRun', DeviceRun);

export default deviceRun;
