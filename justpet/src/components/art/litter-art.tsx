/**
 * A self-cleaning litter box (T5 / Purobot family): a white capsule with a
 * dark entrance, the drum behind it, a camera on the crown and the display
 * strip above the opening.
 *
 * The litter inside the drum follows `litter_percent`; while the box works
 * (cleaning, leveling, ...) the drum turns; a cat in the box shows as ears in
 * the entrance; a full waste drawer lights its indicator.
 */
import { useAnimatedProps } from 'react-native-reanimated';
import Animated from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useAnimate, useArtPalette, useLoop } from './palette';

const AnimatedG = Animated.createAnimatedComponent(G);

const DRUM = { cx: 120, cy: 116, r: 56 };

export function LitterArt({
  size = 220,
  litterPct = null,
  working = false,
  occupied = false,
  wasteFull = false,
  offline = false,
}: {
  size?: number;
  litterPct?: number | null;
  working?: boolean;
  occupied?: boolean;
  wasteFull?: boolean;
  offline?: boolean;
}) {
  const c = useArtPalette();
  const spin = useAnimate(working && !offline);
  const t = useLoop(spin, 6000);
  const level = litterPct ?? 60;
  // Litter surface height inside the drum circle.
  const surface = DRUM.cy + DRUM.r - (DRUM.r * 1.1 * level) / 100;

  const drumProps = useAnimatedProps(() => {
    // Rock back and forth like the real drum rather than spinning freely.
    const a = Math.sin(t.value * Math.PI * 2) * 140;
    return { transform: `rotate(${a.toFixed(2)} ${DRUM.cx} ${DRUM.cy})` };
  });

  const led = offline ? c.steelShade : wasteFull ? c.ledError : spin ? c.ledWarn : c.led;

  return (
    <Svg width={size} height={size} viewBox="0 0 240 240">
      <Defs>
        <ClipPath id="drum">
          <Circle cx={DRUM.cx} cy={DRUM.cy} r={DRUM.r} />
        </ClipPath>
        <LinearGradient id="shell" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={c.body} />
          <Stop offset="1" stopColor={c.bodyShade} />
        </LinearGradient>
      </Defs>

      <Ellipse cx={120} cy={216} rx={100} ry={9} fill={c.shadow} />

      {/* base / waste drawer */}
      <Rect x={30} y={170} width={180} height={40} rx={16} fill={c.bodyShade} stroke={c.stroke} strokeWidth={1.2} />
      <Rect x={92} y={190} width={56} height={6} rx={3} fill={c.stroke} />
      {wasteFull ? <Circle cx={160} cy={193} r={3.4} fill={c.ledError} /> : null}

      {/* capsule shell */}
      <Path
        d="M 30 176 V 110 Q 30 26 120 26 Q 210 26 210 110 V 176 Z"
        fill="url(#shell)"
        stroke={c.stroke}
        strokeWidth={1.5}
      />

      {/* drum seen through the entrance */}
      <Circle cx={DRUM.cx} cy={DRUM.cy} r={DRUM.r + 6} fill={c.bodyShade} />
      <Circle cx={DRUM.cx} cy={DRUM.cy} r={DRUM.r} fill={c.dark} />
      <G clipPath="url(#drum)">
        <AnimatedG animatedProps={drumProps}>
          <Path
            d={`M ${DRUM.cx - DRUM.r - 4} ${surface} Q ${DRUM.cx} ${surface - 6} ${DRUM.cx + DRUM.r + 4} ${surface} V ${DRUM.cy + DRUM.r + 6} H ${DRUM.cx - DRUM.r - 4} Z`}
            fill={c.litter}
          />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Circle
              key={i}
              cx={DRUM.cx - 36 + i * 14}
              cy={surface + 7 + (i % 2) * 5}
              r={2}
              fill={c.litterDark}
            />
          ))}
          {/* the drum's inner rib, so the rotation is visible */}
          <Path
            d={`M ${DRUM.cx - DRUM.r} ${DRUM.cy} A ${DRUM.r} ${DRUM.r} 0 0 1 ${DRUM.cx} ${DRUM.cy - DRUM.r}`}
            stroke={c.steelShade}
            strokeOpacity={0.35}
            strokeWidth={5}
            fill="none"
          />
        </AnimatedG>
      </G>
      <Circle cx={DRUM.cx} cy={DRUM.cy} r={DRUM.r} fill="none" stroke={c.glassEdge} strokeWidth={2} />

      {/* a cat in the box: ears and eyes in the entrance */}
      {occupied && !offline ? (
        <G>
          <Path d="M 96 120 L 104 96 L 114 114 Z M 144 120 L 136 96 L 126 114 Z" fill={c.cat} />
          <Ellipse cx={120} cy={128} rx={28} ry={18} fill={c.cat} />
          <Ellipse cx={110} cy={124} rx={3.2} ry={4} fill="#D8F0A8" />
          <Ellipse cx={130} cy={124} rx={3.2} ry={4} fill="#D8F0A8" />
        </G>
      ) : null}

      {/* crown: camera and display strip */}
      <Rect x={96} y={38} width={48} height={9} rx={4.5} fill={c.dark} />
      <Rect x={102} y={41} width={18} height={3} rx={1.5} fill={led} opacity={0.9} />
      <Circle cx={133} cy={42.5} r={2.6} fill="#3B4650" />
      <Circle cx={120} cy={170} r={3.2} fill={led} />
    </Svg>
  );
}
