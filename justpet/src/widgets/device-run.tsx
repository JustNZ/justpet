/**
 * The Live Activity for a device at work: a litter box that is cleaning (or
 * counting down to its automatic clean after a visit), a feeder serving a
 * meal. Lock screen banner plus the Dynamic Island.
 *
 * Same rules as the widget (`today-widget.tsx`): the layout runs in the
 * extension, sees only its props and Expo UI, and every word arrives
 * translated. Times travel as epoch ms, because props cross as JSON.
 *
 * There is no push channel for these: the app starts, updates and ends them
 * while it runs (`widgets/sync.tsx`), and each carries a stale date so iOS
 * greys out one the app could not finish.
 */
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  font,
  foregroundStyle,
  lineLimit,
  monospacedDigit,
  padding,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

export interface DeviceRunProps {
  kind: 'litter' | 'feeder';
  /** The device's name in HA. */
  name: string;
  /** What it is doing, translated: "Cleaning …", "Serving 20 g". */
  line: string;
  /** Counting down to this (epoch ms) -- the automatic clean -- or null while it works. */
  until: number | null;
  /** When the current phase began (epoch ms). */
  since: number;
  done: boolean;
}

const DeviceRun = (props: DeviceRunProps, env: LiveActivityEnvironment) => {
  'widget';
  const teal = '#14A38B';
  const muted = env.colorScheme === 'dark' ? '#A1A1A6' : '#6B6B70';
  const icon = props.done ? 'checkmark.circle.fill' : props.kind === 'feeder' ? 'fork.knife' : 'arrow.triangle.2.circlepath';
  const range = props.until ? { lower: new Date(props.since), upper: new Date(props.until) } : null;
  const symbol = (size: number) => <Image systemName={icon} size={size} color={teal} />;
  const timer = (size: number) =>
    range ? (
      <Text
        timerInterval={range}
        countsDown
        modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit(), foregroundStyle(teal)]}
      />
    ) : null;

  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint(null)]}>
        {symbol(28)}
        <VStack alignment="leading" spacing={4}>
          <Text modifiers={[font({ size: 13 }), foregroundStyle(muted), lineLimit(1)]}>{props.name}</Text>
          <Text modifiers={[font({ size: 17, weight: 'semibold' }), lineLimit(1)]}>{props.line}</Text>
        </VStack>
        <Spacer />
        {timer(22)}
      </HStack>
    ),
    compactLeading: symbol(14),
    compactTrailing: range ? (
      timer(14)
    ) : (
      <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(teal), lineLimit(1)]}>
        {props.done ? '✓' : '…'}
      </Text>
    ),
    minimal: symbol(14),
    expandedLeading: symbol(26),
    expandedCenter: (
      <VStack spacing={2}>
        <Text modifiers={[font({ size: 13 }), foregroundStyle(muted), lineLimit(1)]}>{props.name}</Text>
        <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.line}</Text>
      </VStack>
    ),
    expandedTrailing: timer(18),
  };
};

export const deviceRun = createLiveActivity<DeviceRunProps>('DeviceRun', DeviceRun);

export default deviceRun;
