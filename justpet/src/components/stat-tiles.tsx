import { Text } from 'panelui-native';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useCSSVariable } from 'uniwind';
import type { Stat, Tone } from '../devices/summary';

export const TONE_TEXT: Record<Tone, string> = {
  default: 'text-foreground',
  success: 'text-success-foreground',
  warning: 'text-warning-foreground',
  danger: 'text-destructive',
};

const TONE_VAR: Record<Tone, string> = {
  default: '--color-info',
  success: '--color-success',
  warning: '--color-warning',
  danger: '--color-destructive',
};

function Ring({ pct, tone }: { pct: number; tone: Tone }) {
  const [color, track] = useCSSVariable([TONE_VAR[tone], '--color-muted']) as string[];
  const r = 15;
  const len = 2 * Math.PI * r;
  return (
    <Svg width={36} height={36} viewBox="0 0 36 36">
      <Circle cx={18} cy={18} r={r} stroke={track} strokeWidth={3.5} fill="none" />
      <Circle
        cx={18}
        cy={18}
        r={r}
        stroke={color}
        strokeWidth={3.5}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={`${(len * pct) / 100} ${len}`}
        transform="rotate(-90 18 18)"
      />
    </Svg>
  );
}

/** Three key figures under a device, PetKit-style. */
export function StatTiles({ stats: all, compact = false }: { stats: Stat[]; compact?: boolean }) {
  // A figure the device does not report is left out rather than shown as "–".
  const stats = all.filter((s) => s.value !== '–');
  if (!stats.length) return null;
  return (
    <View className="flex-row gap-2">
      {stats.map((s) => (
        <View
          key={s.key}
          className={compact ? 'flex-1 gap-0.5' : 'flex-1 items-center gap-1.5 rounded-2xl bg-secondary px-2 py-3'}
        >
          {!compact && typeof s.pct === 'number' ? <Ring pct={s.pct} tone={s.tone} /> : null}
          <Text weight="semibold" size={compact ? 'sm' : 'base'} className={TONE_TEXT[s.tone]} numberOfLines={1}>
            {s.value}
          </Text>
          <Text size="xs" muted numberOfLines={1} className={compact ? '' : 'text-center'}>
            {s.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
