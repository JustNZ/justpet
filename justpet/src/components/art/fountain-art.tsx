/**
 * A cordless fountain (CTW3 / Eversweet family) with live water.
 *
 * The tank's water surface is always in gentle motion; while the pump runs,
 * the spout on the steel top bubbles and rings spread across the plate, and
 * while a cat is drinking a second set of ripples answers. Water low drops
 * the level and turns the status light amber.
 */
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useAnimate, useArtPalette, useLoop } from './palette';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

/** Tank window, in viewBox units. */
const TANK = { x: 46, y: 108, w: 148, h: 76 };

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
    const top = TANK.y + TANK.h * (1 - level / 100);
    const p = (phase.value + offset) * Math.PI * 2;
    let d = `M ${TANK.x} ${TANK.y + TANK.h + 4} L ${TANK.x} ${top}`;
    for (let x = 0; x <= TANK.w; x = x === TANK.w ? x + 1 : Math.min(x + 6, TANK.w)) {
      const y = top + Math.sin(p + (x / TANK.w) * Math.PI * 2) * amplitude;
      d += ` L ${TANK.x + x} ${y.toFixed(2)}`;
    }
    d += ` L ${TANK.x + TANK.w} ${TANK.y + TANK.h + 4} Z`;
    return { d };
  });
  return <AnimatedPath animatedProps={props} fill={fill} />;
}

function Ring({ t, delay, cx, cy, maxRx, color }: {
  t: SharedValue<number>;
  delay: number;
  cx: number;
  cy: number;
  maxRx: number;
  color: string;
}) {
  const props = useAnimatedProps(() => {
    const k = (t.value + delay) % 1;
    return {
      rx: 6 + k * maxRx,
      ry: 2 + k * maxRx * 0.28,
      strokeOpacity: 0.7 * (1 - k),
    };
  });
  return (
    <AnimatedEllipse animatedProps={props} cx={cx} cy={cy} fill="none" stroke={color} strokeWidth={1.6} />
  );
}

function Bubble({ t, color }: { t: SharedValue<number>; color: string }) {
  const props = useAnimatedProps(() => {
    const s = Math.sin(t.value * Math.PI * 2);
    return { rx: 11 + s * 1.6, ry: 6.5 + s * 2.2 };
  });
  return <AnimatedEllipse animatedProps={props} cx={120} cy={71} fill={color} />;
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
  const phase = useLoop(idle, pump ? 2600 : 5200);
  const rings = useLoop(pump, 1800);
  const sips = useLoop(drink, 1300);
  const led = offline ? c.steelShade : waterLow ? c.ledWarn : c.led;

  return (
    <Svg width={size} height={size} viewBox="0 0 240 240">
      <Defs>
        <ClipPath id="tank">
          <Rect x={TANK.x} y={TANK.y} width={TANK.w} height={TANK.h} rx={18} />
        </ClipPath>
        <LinearGradient id="steel" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.steel} />
          <Stop offset="1" stopColor={c.steelShade} />
        </LinearGradient>
        <LinearGradient id="pool" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.water} />
          <Stop offset="1" stopColor={c.waterDeep} />
        </LinearGradient>
      </Defs>

      <Ellipse cx={120} cy={214} rx={92} ry={9} fill={c.shadow} />

      {/* body */}
      <Rect x={34} y={84} width={172} height={126} rx={40} fill={c.body} stroke={c.stroke} strokeWidth={1.5} />
      <Rect x={34} y={176} width={172} height={34} rx={22} fill={c.bodyShade} />

      {/* translucent tank window with live water */}
      <Rect x={TANK.x} y={TANK.y} width={TANK.w} height={TANK.h} rx={18} fill={c.glass} />
      <G clipPath="url(#tank)">
        <Wave phase={phase} level={waterPct} amplitude={pump ? 3.2 : 1.8} offset={0.35} fill={c.waterDeep} />
        <Wave phase={phase} level={waterPct - 2} amplitude={pump ? 2.6 : 1.4} offset={0} fill={c.water} />
      </G>
      <Rect x={TANK.x} y={TANK.y} width={TANK.w} height={TANK.h} rx={18} fill="none" stroke={c.glassEdge} strokeWidth={1.2} />
      <Path d={`M ${TANK.x + 14} ${TANK.y + 10} q 6 26 0 52`} stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={3} strokeLinecap="round" fill="none" />

      {/* steel top plate with its pool */}
      <Ellipse cx={120} cy={86} rx={88} ry={26} fill="url(#steel)" stroke={c.stroke} strokeWidth={1.2} />
      <Ellipse cx={120} cy={84} rx={72} ry={19} fill="url(#pool)" opacity={offline ? 0.5 : 0.9} />
      {pump ? (
        <G>
          <Ring t={rings} delay={0} cx={120} cy={84} maxRx={60} color={c.waterFoam} />
          <Ring t={rings} delay={0.5} cx={120} cy={84} maxRx={60} color={c.waterFoam} />
        </G>
      ) : null}
      {drink ? (
        <G>
          <Ring t={sips} delay={0} cx={150} cy={88} maxRx={28} color="#FFFFFF" />
          <Ring t={sips} delay={0.45} cx={150} cy={88} maxRx={28} color="#FFFFFF" />
        </G>
      ) : null}

      {/* spout: a bubbling dome while the pump runs */}
      <Ellipse cx={120} cy={78} rx={15} ry={6} fill={c.steelShade} />
      {pump ? <Bubble t={rings} color={c.waterFoam} /> : <Ellipse cx={120} cy={74} rx={8} ry={3} fill={c.water} />}

      {/* status light */}
      <Circle cx={120} cy={196} r={3.4} fill={led} />
    </Svg>
  );
}
