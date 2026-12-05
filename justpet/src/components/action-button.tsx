/**
 * The button for a device action (Feed, Clean, ...). After HA accepts the
 * call it gives a short bounce and reads "✓ Started" for a moment -- the
 * answer appears where the finger is, not in a toast at the screen's edge.
 */
import { Button, type ButtonProps } from 'panelui-native';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import type { Action } from '../devices/summary';

export function ActionButton({
  action,
  busy,
  done,
  onRun,
  fill = false,
  stretch = false,
  ...button
}: {
  action: Action;
  busy: string | null;
  done: string | null;
  onRun: (action: Action) => void;
  /** Take the row's free width (the button's own `flex-1` cannot reach past the wrapper). */
  fill?: boolean;
  /** Span the parent's width even where it centres its children (a tile). */
  stretch?: boolean;
} & Omit<ButtonProps, 'children' | 'onPress' | 'loading'>) {
  const { t } = useTranslation();
  const isDone = done === action.key;
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!isDone || reduced) return;
    scale.value = withSequence(withTiming(1.06, { duration: 120 }), withSpring(1, { damping: 9, stiffness: 220 }));
  }, [isDone, reduced, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={[fill ? { flex: 1 } : null, stretch ? { alignSelf: 'stretch' } : null, style]}>
      <Button {...button} loading={busy === action.key} onPress={() => onRun(action)}>
        {isDone ? `✓ ${t('actions.started')}` : action.label}
      </Button>
    </Animated.View>
  );
}
