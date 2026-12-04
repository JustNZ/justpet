/**
 * A cordless fountain (CTW3 / Eversweet family), seen in one consistent
 * three-quarter view from above: a rounded square body whose top face holds
 * the steel tray and its pool, the spout in the middle, and a small level
 * window on the front.
 *
 * The water in the level window moves gently all the time. While the pump
 * runs, the spout wells up and rings spread across the pool; while a cat is
 * drinking, ripples answer at the front edge. Water low drops the level and
 * turns the status light amber.
 */
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useAnimate, useArtPalette, useLoop } from './palette';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

/** Level window on the front face, in viewBox units. */
const WIN = { x: 88, y: 128, w: 64, h: 44 };
/** The pool on the top face and the spout at its centre. */
const POOL = { x: 62, y: 62, w: 116, h: 36 };
const SPOUT = { cx: 120, cy: 79 };

function Wave({
  phase,
  level,
  amplitude,
  offset,
  fill,
}: {
  phase: SharedValue<number>;
  level: number;
  amplitude: number;
  offset: number;
  fill: string;
}) {
  const props = useAnimatedProps(() => {
    const top = WIN.y + WIN.h * (1 - level / 100);
    const p = (phase.value + offset) * Math.PI * 2;
    let d = `M ${WIN.x} ${WIN.y + WIN.h + 4} L ${WIN.x} ${top}`;
    for (let x = 0; x <= WIN.w; x = x === WIN.w ? x + 1 : Math.min(x + 4, WIN.w)) {
      const y = top + Math.sin(p + (x / WIN.w) * Math.PI * 2) * amplitude;
      d += ` L ${WIN.x + x} ${y.toFixed(2)}`;
    }
    d += ` L ${WIN.x + WIN.w} ${WIN.y + WIN.h + 4} Z`;
    return { d };
  });
  return <AnimatedPath animatedProps={props} fill={fill} />;
}

/** A ring spreading over the pool, flattened by the perspective. */
function Ring({ t, delay, cx, cy, max, color, width = 1.4 }: {
  t: SharedValue<number>;
  delay: number;
  cx: number;
  cy: number;
  max: number;
  color: string;
  width?: number;
}) {
  const props = useAnimatedProps(() => {
    const k = (t.value + delay) % 1;
    return { rx: 5 + k * max, ry: 1.8 + k * max * 0.3, strokeOpacity: 0.75 * (1 - k) };
  });
  return <AnimatedEllipse animatedProps={props} cx={cx} cy={cy} fill="none" stroke={color} strokeWidth={width} />;
}

/** The water welling up over the spout. */
function Dome({ t, color }: { t: SharedValue<number>; color: string }) {
  const props = useAnimatedProps(() => {
    const s = Math.sin(t.value * Math.PI * 4);
    return { rx: 9 + s * 0.8, ry: 4.2 + s * 1.2, cy: SPOUT.cy - 3 - s * 0.6 };
  });
  return <AnimatedEllipse animatedProps={props} cx={SPOUT.cx} fill={color} />;
}

export function FountainArt({
  size = 220,
  waterPct = 72,
  running = false,
  drinking = false,
  waterLow = false,
  offline = false,
}: {
  size?: number;
  waterPct?: number;
  running?: boolean;
  drinking?: boolean;
  waterLow?: boolean;
  offline?: boolean;
}) {
  const c = useArtPalette();
  const idle = useAnimate(!offline);
  const pump = useAnimate(running && !offline);
  const drink = useAnimate(drinking && !offline);
  const phase = useLoop(idle, pump ? 2800 : 5600);
  const rings = useLoop(pump, 2200);
  const sips = useLoop(drink, 1300);
  const led = offline ? c.steelShade : waterLow ? c.ledWarn : c.led;

  return (
    <Svg width={size} height={size} viewBox="0 0 240 240">
      <Defs>
        <ClipPath id="win">
          <Rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={12} />
        </ClipPath>
        <ClipPath id="poolClip">
          <Rect x={POOL.x} y={POOL.y} width={POOL.w} height={POOL.h} rx={30} ry={16} />
        </ClipPath>
        <LinearGradient id="front" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.body} />
          <Stop offset="1" stopColor={c.bodyShade} />
        </LinearGradient>
        <LinearGradient id="tray" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.steelShade} />
          <Stop offset="1" stopColor={c.steel} />
        </LinearGradient>
        <LinearGradient id="pool" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.waterDeep} />
          <Stop offset="1" stopColor={c.water} />
        </LinearGradient>
      </Defs>

      <Ellipse cx={120} cy={206} rx={86} ry={8} fill={c.shadow} />

      {/* front face */}
      <Rect x={38} y={80} width={164} height={122} rx={30} fill="url(#front)" stroke={c.stroke} strokeWidth={1.4} />
      {/* soft vertical highlight on the left edge */}
      <Path d="M 50 104 V 176" stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={4} strokeLinecap="round" />

      {/* top face */}
      <Rect x={38} y={50} width={164} height={60} rx={40} ry={26} fill={c.body} stroke={c.stroke} strokeWidth={1.4} />

      {/* steel tray and its pool */}
      <Rect x={52} y={56} width={136} height={48} rx={36} ry={21} fill="url(#tray)" />
      <Rect x={POOL.x} y={POOL.y} width={POOL.w} height={POOL.h} rx={30} ry={16} fill="url(#pool)" opacity={offline ? 0.5 : 1} />
      <G clipPath="url(#poolClip)">
        {/* a still sheen, so the pool reads as water even when the pump is off */}
        <Ellipse cx={96} cy={70} rx={22} ry={3} fill="#FFFFFF" opacity={0.22} />
        {pump ? (
          <G>
            <Ring t={rings} delay={0} cx={SPOUT.cx} cy={SPOUT.cy} max={56} color={c.waterFoam} />
            <Ring t={rings} delay={0.33} cx={SPOUT.cx} cy={SPOUT.cy} max={56} color={c.waterFoam} />
            <Ring t={rings} delay={0.66} cx={SPOUT.cx} cy={SPOUT.cy} max={56} color={c.waterFoam} />
          </G>
        ) : null}
        {drink ? (
          <G>
            <Ring t={sips} delay={0} cx={138} cy={92} max={22} color="#FFFFFF" width={1.8} />
            <Ring t={sips} delay={0.5} cx={138} cy={92} max={22} color="#FFFFFF" width={1.8} />
          </G>
        ) : null}
      </G>

      {/* spout: a steel disc, and water welling over it while the pump runs */}
      <Ellipse cx={SPOUT.cx} cy={SPOUT.cy + 1} rx={12} ry={4.5} fill={c.steel} stroke={c.steelShade} strokeWidth={1} />
      {pump ? (
        <G>
          <Dome t={rings} color={c.water} />
          <Ellipse cx={SPOUT.cx - 3} cy={SPOUT.cy - 5} rx={3} ry={1.2} fill="#FFFFFF" opacity={0.7} />
        </G>
      ) : null}

      {/* level window on the front */}
      <Rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={12} fill={c.glass} />
      <G clipPath="url(#win)">
        <Wave phase={phase} level={waterPct} amplitude={pump ? 2 : 1.2} offset={0.35} fill={c.waterDeep} />
        <Wave phase={phase} level={waterPct - 3} amplitude={pump ? 1.6 : 1} offset={0} fill={c.water} />
      </G>
      <Rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={12} fill="none" stroke={c.glassEdge} strokeWidth={1.2} />
      <Path d={`M ${WIN.x + 9} ${WIN.y + 8} v 18`} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={2.4} strokeLinecap="round" />

      {/* status light */}
      <Circle cx={120} cy={188} r={3.2} fill={led} />
    </Svg>
  );
}
