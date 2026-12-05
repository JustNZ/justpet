/**
 * The owner's cordless fountain (CTW3), seen from the front and above, as it
 * stands: a white, slightly tapering box whose top is a broad rim around a
 * dark square basin of water, a LOCK clip on the rim's left end, and the
 * small sensor module sitting on the rim at the back right -- a dark window
 * at its front, its status light on top.
 *
 * There is no level window on this fountain, so none is drawn: how much water
 * is left shows in the basin itself (the dark wall shows above a low water
 * line) and in the module's light, amber when the water is low. While the
 * pump runs, rings spread across the water; while a cat drinks, ripples
 * answer at the front edge.
 *
 * A badge in the top corner names the state (a pump fault, water low, filter
 * or cleaning due, a cat drinking, offline); a fault rings the basin in red,
 * and an offline fountain goes grey.
 */
import { LucideCat, LucideCloudOff, LucideDroplet, LucideFilter, LucideTriangleAlert } from 'lucide-react-native';
import { View } from 'react-native';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { ArtBadge, BADGE_COLORS, type Badge } from './badge';
import { useAnimate, useArtPalette, useLoop } from './palette';

const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

/** The basin on the top face, in viewBox units. */
const BASIN = { x: 48, y: 66, w: 110, h: 46, rx: 14, ry: 10 };

/** A ring spreading over the water, flattened by the perspective. */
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
    return { rx: 4 + k * max, ry: 1.5 + k * max * 0.32, strokeOpacity: 0.6 * (1 - k) };
  });
  return <AnimatedEllipse animatedProps={props} cx={cx} cy={cy} fill="none" stroke={color} strokeWidth={width} />;
}

function badgeOf(s: { offline: boolean; fault: boolean; waterLow: boolean; careDue: boolean; drinking: boolean }): Badge | null {
  if (s.offline) return { icon: LucideCloudOff, color: BADGE_COLORS.offline };
  if (s.fault) return { icon: LucideTriangleAlert, color: BADGE_COLORS.problem };
  if (s.waterLow) return { icon: LucideDroplet, color: BADGE_COLORS.warn };
  if (s.careDue) return { icon: LucideFilter, color: BADGE_COLORS.warn };
  if (s.drinking) return { icon: LucideCat, color: BADGE_COLORS.cat };
  return null;
}

export function FountainArt({
  size = 220,
  waterPct = 72,
  running = false,
  drinking = false,
  waterLow = false,
  fault = false,
  careDue = false,
  offline = false,
}: {
  size?: number;
  waterPct?: number;
  running?: boolean;
  drinking?: boolean;
  waterLow?: boolean;
  /** The pump reports a breakdown. */
  fault?: boolean;
  /** The filter is used up or the fountain is due for cleaning. */
  careDue?: boolean;
  offline?: boolean;
}) {
  const c = useArtPalette();
  const live = !offline;
  const badge = badgeOf({
    offline,
    fault: live && fault,
    waterLow: live && waterLow,
    careDue: live && careDue,
    drinking: live && drinking,
  });
  const pump = useAnimate(running && !offline);
  const drink = useAnimate(drinking && !offline);
  const rings = useLoop(pump, 2400);
  const sips = useLoop(drink, 1300);
  const led = offline ? c.steelShade : fault ? c.ledError : waterLow || careDue ? c.ledWarn : c.led;
  // The basin's dark wall shows above the water line: a sliver when full,
  // a broad band when low.
  const wall = 3 + (1 - Math.max(0, Math.min(100, waterPct)) / 100) * 16;
  const B = BASIN;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 240 240" opacity={live ? 1 : 0.55}>
        <Defs>
          <ClipPath id="water">
            <Rect x={B.x} y={B.y + wall} width={B.w} height={B.h - wall} rx={B.rx} ry={B.ry} />
          </ClipPath>
          <LinearGradient id="front" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.body} />
            <Stop offset="1" stopColor={c.bodyShade} />
          </LinearGradient>
          <LinearGradient id="frontEdge" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={c.bodyShade} stopOpacity={0.9} />
            <Stop offset="0.12" stopColor={c.body} stopOpacity={0} />
            <Stop offset="0.88" stopColor={c.body} stopOpacity={0} />
            <Stop offset="1" stopColor={c.bodyShade} stopOpacity={0.9} />
          </LinearGradient>
          <LinearGradient id="basin" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1F2428" />
            <Stop offset="1" stopColor="#3A4148" />
          </LinearGradient>
          <LinearGradient id="water" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.waterDeep} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c.waterDeep} stopOpacity={0.2} />
          </LinearGradient>
        </Defs>

        <Ellipse cx={120} cy={210} rx={90} ry={8} fill={c.shadow} />

        {/* front face, tapering a little towards the floor */}
        <Path
          d="M 34 100 L 40 194 Q 41 206 53 206 H 187 Q 199 206 200 194 L 206 100 Z"
          fill="url(#front)"
          stroke={c.stroke}
          strokeWidth={1.4}
        />
        <Path d="M 34 100 L 40 194 Q 41 206 53 206 H 187 Q 199 206 200 194 L 206 100 Z" fill="url(#frontEdge)" />
        <Path d="M 48 124 L 51 188" stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={4} strokeLinecap="round" />

        {/* top face: the broad rim, and the clear lip round its edge */}
        <Rect x={34} y={58} width={172} height={62} rx={26} ry={18} fill={c.body} stroke={c.stroke} strokeWidth={1.4} />
        <Rect x={39} y={61} width={162} height={56} rx={23} ry={15} fill="none" stroke="#FFFFFF" strokeOpacity={0.7} strokeWidth={1.4} />

        {/* the basin and its water */}
        <Rect x={B.x - 3} y={B.y - 3} width={B.w + 6} height={B.h + 6} rx={B.rx + 2} ry={B.ry + 2} fill={c.stroke} opacity={0.5} />
        <Rect x={B.x} y={B.y} width={B.w} height={B.h} rx={B.rx} ry={B.ry} fill="url(#basin)" />
        <Rect x={B.x} y={B.y + wall} width={B.w} height={B.h - wall} rx={B.rx} ry={B.ry} fill="url(#water)" opacity={offline ? 0.5 : 1} />
        <G clipPath="url(#water)">
          {/* the window's reflection, as on the real water */}
          <Path d={`M ${B.x + 34} ${B.y + B.h} L ${B.x + 52} ${B.y + wall} H ${B.x + 66} L ${B.x + 48} ${B.y + B.h} Z`} fill="#FFFFFF" opacity={0.14} />
          {pump ? (
            <G>
              <Ring t={rings} delay={0} cx={B.x + B.w / 2} cy={B.y + wall + 8} max={52} color={c.waterFoam} />
              <Ring t={rings} delay={0.33} cx={B.x + B.w / 2} cy={B.y + wall + 8} max={52} color={c.waterFoam} />
              <Ring t={rings} delay={0.66} cx={B.x + B.w / 2} cy={B.y + wall + 8} max={52} color={c.waterFoam} />
            </G>
          ) : null}
          {drink ? (
            <G>
              <Ring t={sips} delay={0} cx={B.x + 40} cy={B.y + B.h - 6} max={20} color="#FFFFFF" width={1.8} />
              <Ring t={sips} delay={0.5} cx={B.x + 40} cy={B.y + B.h - 6} max={20} color="#FFFFFF" width={1.8} />
            </G>
          ) : null}
        </G>
        {live && fault ? (
          <Rect x={B.x - 6} y={B.y - 6} width={B.w + 12} height={B.h + 12} rx={B.rx + 4} ry={B.ry + 4} fill="none" stroke={c.ledError} strokeWidth={3.5} />
        ) : null}

        {/* the clip at the basin's back edge, and LOCK on the rim's left end */}
        <Rect x={140} y={60} width={13} height={8} rx={2} fill={c.body} stroke={c.stroke} strokeWidth={1} />
        <Rect x={38} y={98} width={13} height={16} rx={2.5} fill={c.body} stroke={c.stroke} strokeWidth={1.1} />
        <Path d="M 41 104 H 48" stroke={c.stroke} strokeWidth={1} />

        {/* the sensor module on the back right of the rim */}
        <Rect x={158} y={52} width={46} height={22} rx={6} fill={c.bodyShade} stroke={c.stroke} strokeWidth={1.2} />
        <Rect x={158} y={38} width={46} height={20} rx={6} fill={c.body} stroke={c.stroke} strokeWidth={1.2} />
        <Rect x={162} y={58} width={17} height={10} rx={3.5} fill={c.dark} />
        <Circle cx={174} cy={46} r={1.3} fill={c.stroke} />
        <Circle cx={181} cy={46} r={1.9} fill={led} />
        <Circle cx={188} cy={46} r={1.3} fill={c.stroke} />
      </Svg>
      <ArtBadge badge={badge} size={size} />
    </View>
  );
}
