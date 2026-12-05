/**
 * Feeders, drawn per model family:
 *
 * - `solo`     D4 / D4H: a tall single column, smoked lid, one hopper window.
 * - `dual`     D4S / D4SH: a wider body with two hoppers side by side.
 * - `infinity` D3: a broad block with a display panel and a wide window.
 *
 * The hopper windows show how much food is left (coarse: the devices only
 * report empty / has food / low), the steel bowl shows what is in it, and
 * while the feeder dispenses, kibble falls from the chute into the bowl.
 *
 * A badge in the top corner names the state (feeding, a cat eating, food low,
 * a meal missed, a jam, an error, offline); a jam rings the chute in red, low
 * food outlines the hopper in amber, and an offline feeder goes grey.
 */
import {
  LucideCalendarX,
  LucideCat,
  LucideCloudOff,
  LucideOctagonAlert,
  LucidePackageOpen,
  LucideTriangleAlert,
  LucideUtensils,
} from 'lucide-react-native';
import { View } from 'react-native';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { FeederShape } from '../../devices/view-models';
import { ArtBadge, BADGE_COLORS, type Badge } from './badge';
import { useAnimate, useArtPalette, useLoop, type ArtPalette } from './palette';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface Window {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
  body: { x: number; y: number; w: number; h: number; rx: number };
  lid: { x: number; y: number; w: number; h: number };
  windows: Window[];
  chuteX: number;
  chuteY: number;
  panel?: { x: number; y: number; w: number; h: number };
}

const LAYOUTS: Record<FeederShape, Layout> = {
  solo: {
    body: { x: 72, y: 30, w: 96, h: 150, rx: 34 },
    lid: { x: 74, y: 26, w: 92, h: 26 },
    windows: [{ x: 94, y: 62, w: 52, h: 62 }],
    chuteX: 120,
    chuteY: 150,
  },
  dual: {
    body: { x: 52, y: 34, w: 136, h: 146, rx: 32 },
    lid: { x: 54, y: 30, w: 132, h: 24 },
    windows: [
      { x: 70, y: 64, w: 44, h: 58 },
      { x: 126, y: 64, w: 44, h: 58 },
    ],
    chuteX: 120,
    chuteY: 150,
  },
  infinity: {
    body: { x: 54, y: 40, w: 132, h: 140, rx: 22 },
    lid: { x: 56, y: 36, w: 128, h: 22 },
    windows: [{ x: 70, y: 66, w: 100, h: 46 }],
    chuteX: 120,
    chuteY: 152,
    panel: { x: 98, y: 122, w: 44, h: 16 },
  },
};

function badgeOf(s: {
  offline: boolean;
  error: boolean;
  blocked: boolean;
  mealMissed: boolean;
  foodLow: boolean;
  feeding: boolean;
  eating: boolean;
}): Badge | null {
  if (s.offline) return { icon: LucideCloudOff, color: BADGE_COLORS.offline };
  if (s.error) return { icon: LucideTriangleAlert, color: BADGE_COLORS.problem };
  if (s.blocked) return { icon: LucideOctagonAlert, color: BADGE_COLORS.problem };
  if (s.mealMissed) return { icon: LucideCalendarX, color: BADGE_COLORS.warn };
  if (s.foodLow) return { icon: LucidePackageOpen, color: BADGE_COLORS.warn };
  if (s.feeding) return { icon: LucideUtensils, color: BADGE_COLORS.busy };
  if (s.eating) return { icon: LucideCat, color: BADGE_COLORS.cat };
  return null;
}

function Hopper({ win, pct, c, id, warn }: { win: Window; pct: number | null; c: ArtPalette; id: string; warn: boolean }) {
  const level = pct ?? 55;
  const top = win.y + win.h * (1 - level / 100);
  // A few darker kibbles scattered over the fill, so it reads as food.
  const dots: [number, number][] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 5; col++) {
      const x = win.x + 6 + col * ((win.w - 12) / 4) + (row % 2 ? 4 : 0);
      const y = top + 5 + row * 7;
      if (y < win.y + win.h - 3 && x < win.x + win.w - 3) dots.push([x, y]);
    }
  }
  return (
    <G>
      <Defs>
        <ClipPath id={id}>
          <Rect x={win.x} y={win.y} width={win.w} height={win.h} rx={12} />
        </ClipPath>
      </Defs>
      <Rect x={win.x} y={win.y} width={win.w} height={win.h} rx={12} fill={c.glass} />
      <G clipPath={`url(#${id})`}>
        <Path
          d={`M ${win.x} ${top + 3} Q ${win.x + win.w / 2} ${top - 4} ${win.x + win.w} ${top + 3} V ${win.y + win.h} H ${win.x} Z`}
          fill={c.kibble}
        />
        {dots.map(([x, y], i) => (
          <Circle key={i} cx={x} cy={y} r={2.2} fill={c.kibbleDark} opacity={0.8} />
        ))}
      </G>
      <Rect
        x={win.x}
        y={win.y}
        width={win.w}
        height={win.h}
        rx={12}
        fill="none"
        stroke={warn ? c.ledWarn : c.glassEdge}
        strokeWidth={warn ? 2.4 : 1.2}
      />
      <Path
        d={`M ${win.x + 8} ${win.y + 8} v ${Math.min(24, win.h - 16)}`}
        stroke="#FFFFFF"
        strokeOpacity={0.5}
        strokeWidth={2.5}
        strokeLinecap="round"
      />
    </G>
  );
}

function Kibble({ t, delay, x, from, to, color }: {
  t: SharedValue<number>;
  delay: number;
  x: number;
  from: number;
  to: number;
  color: string;
}) {
  const props = useAnimatedProps(() => {
    const k = (t.value + delay) % 1;
    return { cy: from + (to - from) * k * k, opacity: k < 0.9 ? 1 : (1 - k) * 10 };
  });
  return <AnimatedCircle animatedProps={props} cx={x} r={2.6} fill={color} />;
}

export function FeederArt({
  size = 220,
  shape = 'solo',
  hoppers = [null],
  bowlPct = null,
  feeding = false,
  eating = false,
  foodLow = false,
  blocked = false,
  mealMissed = false,
  error = false,
  offline = false,
}: {
  size?: number;
  shape?: FeederShape;
  hoppers?: (number | null)[];
  bowlPct?: number | null;
  feeding?: boolean;
  eating?: boolean;
  foodLow?: boolean;
  /** The food outlet is jammed. */
  blocked?: boolean;
  /** A planned meal was not dispensed. */
  mealMissed?: boolean;
  error?: boolean;
  offline?: boolean;
}) {
  const c = useArtPalette();
  const live = !offline;
  const badge = badgeOf({
    offline,
    error: live && error,
    blocked: live && blocked,
    mealMissed: live && mealMissed,
    foodLow: live && foodLow,
    feeding: live && feeding,
    eating: live && eating,
  });
  const L = LAYOUTS[shape];
  const dispensing = useAnimate(feeding && !offline);
  const t = useLoop(dispensing, 900);
  const bowl = bowlPct ?? 30;
  const mound = 2 + (bowl / 100) * 9;
  const led = offline ? c.steelShade : error || blocked ? c.ledError : foodLow || mealMissed ? c.ledWarn : c.led;

  return (
    <View style={{ width: size, height: size }}>
    <Svg width={size} height={size} viewBox="0 0 240 240" opacity={live ? 1 : 0.55}>
      <Defs>
        <LinearGradient id="steelBowl" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.steel} />
          <Stop offset="1" stopColor={c.steelShade} />
        </LinearGradient>
        <LinearGradient id="lid" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.dark} stopOpacity={0.55} />
          <Stop offset="1" stopColor={c.dark} stopOpacity={0.8} />
        </LinearGradient>
      </Defs>

      <Ellipse cx={120} cy={214} rx={88} ry={9} fill={c.shadow} />

      {/* base with the bowl recess */}
      <Path
        d={`M ${L.body.x + 6} 172 H ${L.body.x + L.body.w - 6} Q ${L.body.x + L.body.w + 18} 176 ${L.body.x + L.body.w + 16} 196 Q 120 214 ${L.body.x - 16} 196 Q ${L.body.x - 18} 176 ${L.body.x + 6} 172 Z`}
        fill={c.bodyShade}
        stroke={c.stroke}
        strokeWidth={1.2}
      />

      {/* body */}
      <Rect x={L.body.x} y={L.body.y} width={L.body.w} height={L.body.h} rx={L.body.rx} fill={c.body} stroke={c.stroke} strokeWidth={1.5} />
      <Rect x={L.lid.x} y={L.lid.y} width={L.lid.w} height={L.lid.h} rx={L.lid.h / 2} fill="url(#lid)" />
      <Rect x={L.lid.x + 10} y={L.lid.y + 5} width={L.lid.w * 0.35} height={3} rx={1.5} fill="#FFFFFF" opacity={0.35} />

      {L.windows.map((w, i) => (
        <Hopper
          key={i}
          win={w}
          pct={hoppers[i] ?? hoppers[0] ?? null}
          c={c}
          id={`hopper${i}`}
          warn={live && (foodLow || (hoppers[i] ?? hoppers[0]) === 0)}
        />
      ))}

      {L.panel ? (
        <G>
          <Rect x={L.panel.x} y={L.panel.y} width={L.panel.w} height={L.panel.h} rx={5} fill={c.dark} />
          <Rect x={L.panel.x + 6} y={L.panel.y + 6} width={L.panel.w - 22} height={4} rx={2} fill={led} opacity={0.85} />
          <Circle cx={L.panel.x + L.panel.w - 8} cy={L.panel.y + L.panel.h / 2} r={2.6} fill={c.stroke} />
        </G>
      ) : (
        <Circle cx={120} cy={138} r={3.4} fill={led} />
      )}

      {/* chute */}
      {live && blocked ? (
        <Rect x={L.chuteX - 18} y={L.chuteY - 5} width={36} height={22} rx={9} fill="none" stroke={c.ledError} strokeWidth={3} />
      ) : null}
      <Rect x={L.chuteX - 13} y={L.chuteY} width={26} height={12} rx={5} fill={c.dark} opacity={0.75} />

      {dispensing ? (
        <G>
          <Kibble t={t} delay={0} x={116} from={L.chuteY + 12} to={184} color={c.kibble} />
          <Kibble t={t} delay={0.33} x={122} from={L.chuteY + 12} to={186} color={c.kibbleDark} />
          <Kibble t={t} delay={0.66} x={119} from={L.chuteY + 12} to={185} color={c.kibble} />
        </G>
      ) : null}

      {/* steel bowl with its food */}
      <Ellipse cx={120} cy={190} rx={40} ry={12} fill="url(#steelBowl)" stroke={c.steelShade} strokeWidth={1} />
      <Ellipse cx={120} cy={188} rx={31} ry={7} fill={c.inner} />
      {bowl > 0 ? (
        <G>
          <Path d={`M 94 189 Q 120 ${188 - mound * 1.6} 146 189 Q 120 194 94 189 Z`} fill={c.kibble} />
          <Circle cx={110} cy={188 - mound * 0.5} r={2} fill={c.kibbleDark} />
          <Circle cx={124} cy={187 - mound * 0.7} r={2} fill={c.kibbleDark} />
          <Circle cx={134} cy={189 - mound * 0.3} r={2} fill={c.kibbleDark} />
        </G>
      ) : null}
    </Svg>
    <ArtBadge badge={badge} size={size} />
    </View>
  );
}
