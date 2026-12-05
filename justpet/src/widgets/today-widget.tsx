/**
 * The home screen widget: today per cat -- litter visits and food served --
 * plus the box's state and the household's drinks, the same figures as
 * Home's Today card.
 *
 * The layout runs in the widget extension, not in the app: the 'widget'
 * directive turns it into a string at build time, which the extension
 * evaluates with only Expo UI's SwiftUI components and modifiers in scope.
 * So it reaches nothing outside its own body -- no helpers, no i18n, no
 * hooks -- and every word it shows arrives in its props, already translated
 * by the app (`widgets/sync.tsx`).
 *
 * Nothing here fetches: a widget knows only what the app last told it, so
 * it says when that was.
 */
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type WidgetTone = 'ok' | 'busy' | 'warn' | 'problem' | 'offline';

/**
 * No `null` anywhere: the props are stored in the app group's
 * NSUserDefaults, which cannot hold one -- an absent value is a missing key.
 */
export interface TodayWidgetProps {
  /** When the app wrote this (epoch ms); 0 means it never has. */
  updatedAt: number;
  /** `grams` is missing for a cat no feeder is assigned to. */
  cats: { name: string; color: string; visits: number; grams?: number }[];
  box?: { line: string; tone: WidgetTone };
  drinks?: number;
  labels: {
    title: string;
    visits: string;
    food: string;
    drinks: string;
    /** Before the app has run once. */
    empty: string;
  };
}

const TodayWidget = (props: TodayWidgetProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const muted = dark ? '#9A9AA0' : '#6B6B70';
  const toneColor = {
    ok: '#14A38B',
    busy: '#14A38B',
    warn: '#E8A317',
    problem: '#E5484D',
    offline: '#6B7280',
  };
  const toneIcon = {
    ok: 'checkmark.circle.fill',
    busy: 'arrow.triangle.2.circlepath',
    warn: 'exclamationmark.circle.fill',
    problem: 'exclamationmark.triangle.fill',
    offline: 'icloud.slash',
  };
  const root = [
    containerBackground(dark ? '#1C1C1E' : '#FFFFFF', 'widget'),
    widgetURL('justpet://'),
  ];
  const family = env.widgetFamily ?? 'systemMedium';

  if (!props.updatedAt) {
    return (
      <VStack alignment="leading" spacing={4} modifiers={root}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{props.labels.title}</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>{props.labels.empty}</Text>
      </VStack>
    );
  }

  const box = props.box ? (
    <HStack spacing={4}>
      <Image systemName={toneIcon[props.box.tone] as never} size={11} color={toneColor[props.box.tone]} />
      <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(toneColor[props.box.tone]), lineLimit(1)]}>
        {props.box.line}
      </Text>
    </HStack>
  ) : null;

  // Lock screen: one line per cat, the system tints it.
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL('justpet://')]}>
        {props.cats.slice(0, 3).map((c) => (
          <HStack key={c.name} spacing={4}>
            <Text modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1)]}>{c.name}</Text>
            <Spacer />
            <Text modifiers={[font({ size: 13 }), monospacedDigit()]}>
              {c.grams == null ? `${c.visits}×` : `${c.visits}× · ${Math.round(c.grams)} g`}
            </Text>
          </HStack>
        ))}
      </VStack>
    );
  }

  // Small: the cats' visits, the box underneath.
  if (family === 'systemSmall') {
    return (
      <VStack alignment="leading" spacing={6} modifiers={root}>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(muted)]}>{props.labels.title}</Text>
        {props.cats.slice(0, 3).map((c) => (
          <HStack key={c.name} spacing={6}>
            <Image systemName="circle.fill" size={8} color={c.color} />
            <Text modifiers={[font({ size: 14, weight: 'medium' }), lineLimit(1)]}>{c.name}</Text>
            <Spacer />
            <Text modifiers={[font({ size: 16, weight: 'bold', design: 'rounded' }), monospacedDigit()]}>
              {`${c.visits}×`}
            </Text>
          </HStack>
        ))}
        <Spacer />
        {box}
      </VStack>
    );
  }

  // Medium: a row per cat with both figures, then the box and the water.
  return (
    <VStack alignment="leading" spacing={6} modifiers={root}>
      <HStack>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(muted)]}>{props.labels.title}</Text>
        <Spacer />
        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>{props.labels.visits}</Text>
        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), frame({ width: 58, alignment: 'trailing' })]}>
          {props.labels.food}
        </Text>
      </HStack>
      {props.cats.slice(0, 3).map((c) => (
        <HStack key={c.name} spacing={8}>
          <Image systemName="circle.fill" size={9} color={c.color} />
          <Text modifiers={[font({ size: 15, weight: 'medium' }), lineLimit(1)]}>{c.name}</Text>
          <Spacer />
          <Text modifiers={[font({ size: 17, weight: 'bold', design: 'rounded' }), monospacedDigit()]}>
            {`${c.visits}×`}
          </Text>
          <Text
            modifiers={[
              font({ size: 17, weight: 'bold', design: 'rounded' }),
              monospacedDigit(),
              frame({ width: 58, alignment: 'trailing' }),
            ]}
          >
            {c.grams == null ? '–' : `${Math.round(c.grams)} g`}
          </Text>
        </HStack>
      ))}
      <Spacer />
      <HStack spacing={8}>
        {box}
        <Spacer />
        {props.drinks != null ? (
          <HStack spacing={3}>
            <Image systemName="drop.fill" size={11} color="#2F86BC" />
            <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(muted), monospacedDigit()]}>
              {`${props.drinks}× ${props.labels.drinks}`}
            </Text>
          </HStack>
        ) : null}
      </HStack>
    </VStack>
  );
};

export const todayWidget = createWidget<TodayWidgetProps>('JustPetToday', TodayWidget, {
  updatedAt: 0,
  cats: [],
  labels: { title: 'JustPet Home', visits: '', food: '', drinks: '', empty: 'Open the app once to fill this in.' },
});

export default todayWidget;
