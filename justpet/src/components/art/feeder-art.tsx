/**
 * Feeders, drawn from the owner's own devices, front on:
 *
 * - `infinity` D3 (Fresh Element Infinity): a brushed-steel drum under a
 *   round white lid with two finger grips, on a white base whose front holds
 *   two dark sensor windows either side of the button and its light, the
 *   dispenser slot below, and the steel bowl in a white holder in front.
 * - `solo`     D4 / D4H (Fresh Element Solo): a tall white column, the lid
 *   with its front latch, the name printed down the side, a dark outlet at
 *   the foot, and the base running forward into a tray for the steel bowl.
 * - `dual`     D4S / D4SH: a wider body with two hopper windows. Not owned
 *   here, so it is still the generic drawing.
 *
 * Neither the D3 nor the D4 has a window into its hopper, so neither picture
 * invents one: how much food is left is the status light (amber when low)
 * and the badge, which is also all the devices themselves say. The bowl shows
 * what is in it, and while the feeder dispenses, kibble falls from the outlet
 * into the bowl.
 *
 * A badge in the top corner names the state (feeding, a cat eating, food low,
 * a meal missed, a jam, an error, offline); a jam rings the outlet in red, and
 * an offline feeder goes grey.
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
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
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

/** The generic two-hopper body (D4S), the one family not drawn from life. */
const DUAL = {
  body: { x: 52, y: 34, w: 136, h: 146, rx: 32 },
  lid: { x: 54, y: 30, w: 132, h: 24 },
  windows: [
    { x: 70, y: 64, w: 44, h: 58 },
    { x: 126, y: 64, w: 44, h: 58 },
  ] as Window[],
};

/** Where kibble leaves the outlet and lands, per family. */
const DROP: Record<FeederShape, { from: number; to: number }> = {
  infinity: { from: 166, to: 187 },
  solo: { from: 160, to: 181 },
  dual: { from: 162, to: 186 },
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

/** A steel bowl seen from the front and a little above, with its food. */
function Bowl({ cx, cy, rx, ry, pct, c }: { cx: number; cy: number; rx: number; ry: number; pct: number; c: ArtPalette }) {
  const mound = 2 + (pct / 100) * 9;
  const fx = rx * 0.66;
  return (
    <G>
      <Ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="url(#bowlRim)" stroke={c.steelShade} strokeWidth={1} />
      <Ellipse cx={cx} cy={cy + 1} rx={rx * 0.82} ry={ry * 0.66} fill="url(#bowlIn)" />
      {pct > 0 ? (
        <G>
          <Path
            d={`M ${cx - fx} ${cy + 1} Q ${cx} ${cy - mound * 1.6} ${cx + fx} ${cy + 1} Q ${cx} ${cy + 5} ${cx - fx} ${cy + 1} Z`}
            fill={c.kibble}
          />
          <Circle cx={cx - fx * 0.35} cy={cy - mound * 0.5} r={2} fill={c.kibbleDark} />
          <Circle cx={cx + fx * 0.1} cy={cy - mound * 0.7} r={2} fill={c.kibbleDark} />
          <Circle cx={cx + fx * 0.5} cy={cy - mound * 0.25} r={2} fill={c.kibbleDark} />
        </G>
      ) : null}
    </G>
  );
}

/** D3: steel drum, round lid, white base with sensors, bowl holder in front. */
function InfinityBody({ c, led, blocked, bowl }: { c: ArtPalette; led: string; blocked: boolean; bowl: number }) {
  return (
    <G>
      {/* white base, behind the bowl holder */}
      <Rect x={70} y={108} width={100} height={100} rx={14} fill="url(#cylinder)" stroke={c.stroke} strokeWidth={1.2} />

      {/* brushed-steel drum: its bottom edge curves round into the base */}
      <Path d="M 66 38 V 112 Q 120 126 174 112 V 38 Z" fill="url(#steel)" stroke={c.steelShade} strokeWidth={1} />
      <Path d="M 66 112 Q 120 126 174 112" fill="none" stroke={c.steelShade} strokeWidth={1.4} />

      {/* round lid with two finger grips */}
      <Rect x={62} y={28} width={116} height={13} rx={5} fill="url(#cylinder)" stroke={c.stroke} strokeWidth={1.2} />
      <Ellipse cx={120} cy={28} rx={58} ry={7} fill={c.body} stroke={c.stroke} strokeWidth={1.2} />
      <Rect x={76} y={25.5} width={15} height={4} rx={2} fill={c.bodyShade} stroke={c.stroke} strokeWidth={0.6} />
      <Rect x={149} y={25.5} width={15} height={4} rx={2} fill={c.bodyShade} stroke={c.stroke} strokeWidth={0.6} />

      {/* front: two sensor windows, the button and its light */}
      <Ellipse cx={97} cy={138} rx={6.5} ry={5.5} fill={c.dark} />
      <Ellipse cx={143} cy={138} rx={6.5} ry={5.5} fill={c.dark} />
      <Circle cx={120} cy={129} r={1.9} fill={led} />
      <Rect x={117} y={133} width={6} height={11} rx={3} fill={c.body} stroke={c.stroke} strokeWidth={1} />

      {/* dispenser: a recess with the grey slot strip and the dark outlet */}
      <Rect x={88} y={150} width={64} height={18} rx={3} fill={c.bodyShade} stroke={c.stroke} strokeWidth={1} />
      <Rect x={94} y={152} width={52} height={4} rx={2} fill={c.steelShade} />
      <Rect x={104} y={157} width={32} height={9} rx={3} fill={c.dark} opacity={0.8} />
      {blocked ? <Rect x={84} y={146} width={72} height={26} rx={8} fill="none" stroke={c.ledError} strokeWidth={3} /> : null}

      {/* bowl holder: a white ring around the steel bowl */}
      <Rect x={70} y={188} width={100} height={22} rx={10} fill="url(#cylinder)" stroke={c.stroke} strokeWidth={1.2} />
      <Ellipse cx={120} cy={188} rx={50} ry={11} fill={c.body} stroke={c.stroke} strokeWidth={1.2} />
      <Bowl cx={120} cy={188} rx={42} ry={8.5} pct={bowl} c={c} />
    </G>
  );
}

/** D4: tall white column, latched lid, outlet at the foot, bowl tray in front. */
function SoloBody({ c, led, blocked, bowl }: { c: ArtPalette; led: string; blocked: boolean; bowl: number }) {
  return (
    <G>
      {/* the column */}
      <Rect x={80} y={30} width={80} height={156} rx={12} fill="url(#cylinder)" stroke={c.stroke} strokeWidth={1.3} />

      {/* lid: a band with a seam, the latch at the front, the button's light on top */}
      <Rect x={78} y={24} width={84} height={17} rx={8} fill={c.body} stroke={c.stroke} strokeWidth={1.2} />
      <Path d="M 81 41 H 159" stroke={c.stroke} strokeWidth={1.2} />
      <Ellipse cx={120} cy={25.5} rx={6} ry={1.8} fill={led} opacity={0.9} />
      <Rect x={111} y={35} width={18} height={9} rx={2} fill={c.body} stroke={c.stroke} strokeWidth={1} />
      <Rect x={114.5} y={37.5} width={2} height={4} rx={0.8} fill={c.dark} />
      <Rect x={119} y={37.5} width={2} height={4} rx={0.8} fill={c.dark} />
      <Rect x={123.5} y={37.5} width={2} height={4} rx={0.8} fill={c.dark} />

      {/* the name, printed down the side as on the device */}
      <SvgText
        x={150}
        y={54}
        transform="rotate(90 150 54)"
        fontSize={7}
        fontWeight="600"
        letterSpacing={0.9}
        fill={c.steelShade}
      >
        FRESHELEMENT SOLO
      </SvgText>

      {/* the outlet */}
      <Path d="M 100 186 V 162 Q 100 152 110 152 H 130 Q 140 152 140 162 V 186 Z" fill={c.dark} opacity={0.82} />
      {blocked ? <Rect x={94} y={146} width={52} height={36} rx={12} fill="none" stroke={c.ledError} strokeWidth={3} /> : null}

      {/* the base running forward into the bowl tray */}
      <Rect x={68} y={180} width={104} height={25} rx={12} fill="url(#cylinder)" stroke={c.stroke} strokeWidth={1.2} />
      <Ellipse cx={120} cy={180} rx={52} ry={13} fill={c.body} stroke={c.stroke} strokeWidth={1.2} />
      <Bowl cx={120} cy={180} rx={45} ry={10.5} pct={bowl} c={c} />
    </G>
  );
}

/** D4S, generic: two hopper windows in a wide body. */
function DualBody({
  c,
  led,
  blocked,
  bowl,
  hoppers,
  warn,
}: {
  c: ArtPalette;
  led: string;
  blocked: boolean;
  bowl: number;
  hoppers: (number | null)[];
  warn: (i: number) => boolean;
}) {
  const L = DUAL;
  return (
    <G>
      <Path
        d={`M ${L.body.x + 6} 172 H ${L.body.x + L.body.w - 6} Q ${L.body.x + L.body.w + 18} 176 ${L.body.x + L.body.w + 16} 196 Q 120 214 ${L.body.x - 16} 196 Q ${L.body.x - 18} 176 ${L.body.x + 6} 172 Z`}
        fill={c.bodyShade}
        stroke={c.stroke}
        strokeWidth={1.2}
      />
      <Rect x={L.body.x} y={L.body.y} width={L.body.w} height={L.body.h} rx={L.body.rx} fill={c.body} stroke={c.stroke} strokeWidth={1.5} />
      <Rect x={L.lid.x} y={L.lid.y} width={L.lid.w} height={L.lid.h} rx={L.lid.h / 2} fill="url(#lid)" />
      {L.windows.map((w, i) => (
        <Hopper key={i} win={w} pct={hoppers[i] ?? hoppers[0] ?? null} c={c} id={`hopper${i}`} warn={warn(i)} />
      ))}
      <Circle cx={120} cy={138} r={3.4} fill={led} />
      {blocked ? <Rect x={102} y={145} width={36} height={22} rx={9} fill="none" stroke={c.ledError} strokeWidth={3} /> : null}
      <Rect x={107} y={150} width={26} height={12} rx={5} fill={c.dark} opacity={0.75} />
      <Bowl cx={120} cy={190} rx={40} ry={12} pct={bowl} c={c} />
    </G>
  );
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
  const dispensing = useAnimate(feeding && !offline);
  const t = useLoop(dispensing, 900);
  const bowl = bowlPct ?? 30;
  const empty = hoppers.every((h) => h === 0);
  const led = offline
    ? c.steelShade
    : error || blocked
      ? c.ledError
      : foodLow || mealMissed || empty
        ? c.ledWarn
        : c.led;
  const drop = DROP[shape];
  const jam = live && blocked;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 240 240" opacity={live ? 1 : 0.55}>
        <Defs>
          {/* the white plastic is round, so it darkens towards both edges */}
          <LinearGradient id="cylinder" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={c.bodyShade} />
            <Stop offset="0.22" stopColor={c.body} />
            <Stop offset="0.7" stopColor={c.body} />
            <Stop offset="1" stopColor={c.bodyShade} />
          </LinearGradient>
          {/* brushed steel: soft vertical bands of light */}
          <LinearGradient id="steel" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={c.steelShade} />
            <Stop offset="0.16" stopColor={c.steel} />
            <Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={0.9} />
            <Stop offset="0.46" stopColor={c.steel} />
            <Stop offset="0.68" stopColor={c.steelShade} />
            <Stop offset="0.84" stopColor={c.steel} />
            <Stop offset="1" stopColor={c.steelShade} />
          </LinearGradient>
          <LinearGradient id="bowlRim" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={c.steelShade} />
            <Stop offset="0.35" stopColor={c.steel} />
            <Stop offset="1" stopColor={c.steelShade} />
          </LinearGradient>
          <LinearGradient id="bowlIn" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.steelShade} />
            <Stop offset="1" stopColor={c.steel} />
          </LinearGradient>
          <LinearGradient id="lid" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.dark} stopOpacity={0.55} />
            <Stop offset="1" stopColor={c.dark} stopOpacity={0.8} />
          </LinearGradient>
        </Defs>

        <Ellipse cx={120} cy={214} rx={84} ry={8} fill={c.shadow} />

        {shape === 'infinity' ? (
          <InfinityBody c={c} led={led} blocked={jam} bowl={bowl} />
        ) : shape === 'solo' ? (
          <SoloBody c={c} led={led} blocked={jam} bowl={bowl} />
        ) : (
          <DualBody
            c={c}
            led={led}
            blocked={jam}
            bowl={bowl}
            hoppers={hoppers}
            warn={(i) => live && (foodLow || (hoppers[i] ?? hoppers[0]) === 0)}
          />
        )}

        {dispensing ? (
          <G>
            <Kibble t={t} delay={0} x={116} from={drop.from} to={drop.to} color={c.kibble} />
            <Kibble t={t} delay={0.33} x={123} from={drop.from} to={drop.to + 1} color={c.kibbleDark} />
            <Kibble t={t} delay={0.66} x={119} from={drop.from} to={drop.to} color={c.kibble} />
          </G>
        ) : null}
      </Svg>
      <ArtBadge badge={badge} size={size} />
    </View>
  );
}
