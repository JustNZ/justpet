/**
 * A PetKit T5 litter box, drawn from the real one: a white rounded cube whose
 * upper part is the drum -- a big rounded hood with a squarish opening, the
 * green honeycomb sieve across its back and grey litter in its floor -- with
 * a fixed shell to its right, the display and two buttons below that, and
 * the waste bin behind its own door at the front right of the base.
 *
 * The drum turns VERTICALLY, about the left-right axis: seen from the front
 * the opening slides up (or down), flattens and disappears behind the hood
 * while the closed drum shell turns into view, then comes back. That is how
 * every work mode moves:
 *
 * - cleaning: the opening rolls up and away, the drum sifts, and back;
 * - dumping: the same way up, but all the way over the top;
 * - leveling: short quick rocks; resetting / calibrating: one full turn;
 * - maintenance, odor removal, light cycle: the drum stays put -- odor
 *   removal mists inside the opening, light cycle lights it up.
 *
 * It has to read at 112 px on a tile, in a still frame, so a badge in the top
 * corner names the kind of state (turning, spray, light, maintenance, a
 * problem, offline), and problems colour large areas: an error rings the
 * opening in red, a full bin turns the bin door red, a missing bin leaves the
 * door dashed, an offline box goes grey. An unknown litter level is drawn
 * faded rather than made up.
 *
 * The drum's turn is the native group's own 2D `matrix`, never an SVG
 * transform string: Reanimated parses a transform string as CSS on the UI
 * thread, and a throw there aborts a release build.
 */
import {
  LucideArchiveX,
  LucideCloudOff,
  LucideLightbulb,
  LucideRefreshCw,
  LucideSprayCan,
  LucideTrash2,
  LucideTriangleAlert,
  LucideWrench,
  type LucideIcon,
} from 'lucide-react-native';
import type { ComponentType } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  type GProps,
} from 'react-native-svg';
import { useAnimate, useArtPalette, useLoop, type ArtPalette } from './palette';

const AnimatedG = Animated.createAnimatedComponent(G as ComponentType<GProps & { matrix?: number[] }>);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** The drum's front (the hood) and its opening, in viewBox units. */
const HOOD = { x: 21, y: 18, w: 148, h: 154, r: 58 };
const OPENING = { x: 45, y: 50, w: 106, h: 104, r: 24 };
/** Where the drum turns about, and how far its opening travels on the sphere. */
const AXIS_Y = 102;
const TRAVEL = 80;
const SIEVE_GREEN = '#3DAF7C';
const ORANGE = '#E0602B';

/** How the drum moves in each work mode. */
type Motion = 'sift' | 'dump' | 'level' | 'turn' | 'still' | 'rock';

function motionOf(mode: string | null): Motion {
  switch (mode) {
    case 'cleaning':
      return 'sift';
    case 'dumping':
      return 'dump';
    case 'leveling':
      return 'level';
    case 'resetting':
    case 'calibrating':
      return 'turn';
    case null:
    // These move no drum: maintenance, the spray, the light, counter resets.
    case 'maintenance':
    case 'odor removal':
    case 'light cycle':
    case 'reset deodorant':
    case 'reset max deodorant':
      return 'still';
    default:
      // A mode the add-on renders as a raw number: something is happening.
      return 'rock';
  }
}

const PERIOD: Record<Motion, number> = {
  sift: 9000,
  dump: 9000,
  level: 2400,
  turn: 10000,
  still: 1000,
  rock: 4000,
};

function ease(x: number): number {
  'worklet';
  const k = Math.min(Math.max(x, 0), 1);
  return k * k * (3 - 2 * k);
}

/** Drum angle in degrees at loop position `t` (0..1); positive rolls the opening up. */
function drumAngle(motion: Motion, t: number): number {
  'worklet';
  switch (motion) {
    case 'sift':
    case 'dump': {
      // Both roll the opening up; dumping goes all the way over the top, as the
      // T5 does to tip the waste out, cleaning only far enough to sift.
      const far = motion === 'sift' ? 125 : 230;
      const shake = motion === 'sift' ? 4 : 7;
      if (t < 0.3) return far * ease(t / 0.3);
      if (t < 0.45) return far + Math.sin(((t - 0.3) / 0.15) * Math.PI * 6) * shake;
      if (t < 0.75) return far * (1 - ease((t - 0.45) / 0.3));
      return 0;
    }
    case 'level':
      return Math.sin(t * Math.PI * 4) * 14;
    case 'turn':
      return 360 * ease(t);
    case 'rock':
      return Math.sin(t * Math.PI * 2) * 10;
    default:
      return 0;
  }
}

/** An offline box keeps its shape and loses its colour. */
const GREY: Partial<ArtPalette> = {
  body: '#B9BEC2',
  bodyShade: '#A3A9AE',
  stroke: '#8E959B',
  litter: '#8F8F8F',
  litterDark: '#6F6F6F',
  steel: '#9CA3A9',
  steelShade: '#7D858C',
};

type Badge = { icon: LucideIcon; color: string };

const BADGE_COLORS = {
  problem: '#E5484D',
  warn: '#E8A317',
  busy: '#14A38B',
  water: '#2F86BC',
  light: '#D99A1E',
  service: '#64748B',
  offline: '#6B7280',
};

function badgeOf(s: {
  offline: boolean;
  error: boolean;
  binPresent: boolean | null;
  wasteFull: boolean;
  maintenance: boolean;
  motion: Motion;
  mist: boolean;
  lit: boolean;
}): Badge | null {
  if (s.offline) return { icon: LucideCloudOff, color: BADGE_COLORS.offline };
  if (s.error) return { icon: LucideTriangleAlert, color: BADGE_COLORS.problem };
  if (s.binPresent === false) return { icon: LucideArchiveX, color: BADGE_COLORS.warn };
  if (s.wasteFull) return { icon: LucideTrash2, color: BADGE_COLORS.problem };
  if (s.maintenance) return { icon: LucideWrench, color: BADGE_COLORS.service };
  if (s.mist) return { icon: LucideSprayCan, color: BADGE_COLORS.water };
  if (s.lit) return { icon: LucideLightbulb, color: BADGE_COLORS.light };
  if (s.motion !== 'still') return { icon: LucideRefreshCw, color: BADGE_COLORS.busy };
  return null;
}

/** The sieve's honeycomb, as staggered rows of holes across the plate. */
const SIEVE = { x: OPENING.x + 3, y: 90, w: OPENING.w - 6, h: 40 };
const SIEVE_HOLES: [number, number][] = Array.from({ length: 5 }, (_, row) =>
  Array.from({ length: 12 }, (_, col): [number, number] => [
    SIEVE.x + 5 + col * 8.4 + (row % 2) * 4.2,
    SIEVE.y + 5 + row * 7.4,
  ]),
).flat();

const SIEVE_PATH =
  `M ${SIEVE.x} ${SIEVE.y} H ${SIEVE.x + SIEVE.w} V ${SIEVE.y + SIEVE.h - 14} ` +
  `Q ${SIEVE.x + SIEVE.w / 2} ${SIEVE.y + SIEVE.h + 8} ${SIEVE.x} ${SIEVE.y + SIEVE.h - 14} Z`;

/** One puff of deodorizer mist, drifting down from the drum's ceiling. */
function Puff({ t, delay, x }: { t: SharedValue<number>; delay: number; x: number }) {
  const props = useAnimatedProps(() => {
    const k = (t.value + delay) % 1;
    return { cy: OPENING.y + 10 + k * 34, r: 4 + k * 12, opacity: 0.85 * (1 - k) };
  });
  return <AnimatedCircle animatedProps={props} cx={x} fill="#F4FAFD" />;
}

export function LitterArt({
  size = 220,
  litterPct = null,
  mode = null,
  spraying = false,
  occupied = false,
  wasteFull = false,
  binPresent = null,
  error = false,
  offline = false,
}: {
  size?: number;
  litterPct?: number | null;
  /** The work mode as Home Assistant names it (`cleaning`, ...); null when idle. */
  mode?: string | null;
  spraying?: boolean;
  occupied?: boolean;
  wasteFull?: boolean;
  /** False when the waste bin is out; null when the box does not say. */
  binPresent?: boolean | null;
  error?: boolean;
  offline?: boolean;
}) {
  const palette = useArtPalette();
  const c: ArtPalette = offline ? { ...palette, ...GREY } : palette;
  const live = !offline;
  const motion = live ? motionOf(mode) : 'still';
  const mist = live && (spraying || mode === 'odor removal');
  const lit = live && mode === 'light cycle';
  const problem = live && error;
  const badge = badgeOf({
    offline,
    error,
    binPresent,
    wasteFull,
    maintenance: live && mode === 'maintenance',
    motion,
    mist,
    lit,
  });

  const drumT = useLoop(useAnimate(motion !== 'still'), PERIOD[motion]);
  const mistT = useLoop(useAnimate(mist), 2400);
  const glowT = useLoop(useAnimate(lit), 3000);
  const blinkT = useLoop(useAnimate(problem), 1400);

  const known = litterPct !== null;
  const level = litterPct ?? 60;
  const floor = OPENING.y + OPENING.h - 2;
  // Litter surface: the drum's floor up to the sieve's lower edge when full.
  const surface = floor - ((floor - (SIEVE.y + SIEVE.h - 6)) * level) / 100;

  // The opening on a sphere turning about the horizontal axis: it moves up by
  // sin and flattens by cos, and is behind the drum once cos turns negative.
  const drumProps = useAnimatedProps(() => {
    const a = (drumAngle(motion, drumT.value) * Math.PI) / 180;
    const cos = Math.cos(a);
    const squash = Math.max(cos, 0.001);
    return {
      matrix: [1, 0, 0, squash, 0, AXIS_Y - TRAVEL * Math.sin(a) - AXIS_Y * squash],
      opacity: cos > 0.04 ? 1 : 0,
    };
  });
  const glowProps = useAnimatedProps(() => ({
    opacity: 0.8 + 0.2 * Math.sin(glowT.value * Math.PI * 2),
  }));
  const blinkProps = useAnimatedProps(() => ({
    opacity: 0.55 + 0.45 * Math.cos(blinkT.value * Math.PI * 2),
  }));

  const led = !live
    ? c.steelShade
    : error || wasteFull
      ? c.ledError
      : motion !== 'still' || mist || lit || binPresent === false || mode === 'maintenance'
        ? c.ledWarn
        : c.led;

  // The badge sits in the free top-right corner; on a list row's thumbnail it
  // would be too small to read, and the row says the state in words.
  const badgeSize = Math.min(Math.max(size * 0.2, 22), 44);
  const showBadge = badge !== null && size >= 80;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 240 240">
        <Defs>
          <ClipPath id="hood">
            <Rect x={HOOD.x} y={HOOD.y} width={HOOD.w} height={HOOD.h} rx={HOOD.r} />
          </ClipPath>
          <ClipPath id="sieve">
            <Path d={SIEVE_PATH} />
          </ClipPath>
          <ClipPath id="opening">
            <Rect x={OPENING.x} y={OPENING.y} width={OPENING.w} height={OPENING.h} rx={OPENING.r} />
          </ClipPath>
          <LinearGradient id="shell" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.body} />
            <Stop offset="1" stopColor={c.bodyShade} />
          </LinearGradient>
          <LinearGradient id="inside" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#7E878E" />
            <Stop offset="1" stopColor="#B3BABF" />
          </LinearGradient>
          <RadialGradient id="glow" cx="50%" cy="30%" r="70%">
            <Stop offset="0" stopColor="#FFF4D6" stopOpacity={0.95} />
            <Stop offset="0.55" stopColor="#FFE2A0" stopOpacity={0.4} />
            <Stop offset="1" stopColor="#FFE2A0" stopOpacity={0} />
          </RadialGradient>
        </Defs>

        <Ellipse cx={122} cy={229} rx={102} ry={7} fill={c.shadow} />

        {/* base, with the hand slot and the waste bin's door on the right */}
        <Rect x={29} y={146} width={194} height={80} rx={24} fill="url(#shell)" stroke={c.stroke} strokeWidth={1.4} />
        <Rect x={92} y={179} width={20} height={5} rx={2.5} fill={c.dark} />
        {binPresent === false && live ? (
          <Rect
            x={185}
            y={156}
            width={32}
            height={56}
            rx={8}
            fill={c.dark}
            opacity={0.75}
            stroke={c.ledWarn}
            strokeWidth={1.6}
            strokeDasharray="4 3"
          />
        ) : (
          <>
            <Rect
              x={185}
              y={156}
              width={32}
              height={56}
              rx={8}
              fill={wasteFull && live ? c.ledError : c.body}
              fillOpacity={wasteFull && live ? 0.28 : 1}
              stroke={wasteFull && live ? c.ledError : c.stroke}
              strokeWidth={wasteFull && live ? 1.8 : 1.1}
            />
            <Rect x={211} y={172} width={2.4} height={20} rx={1.2} fill={wasteFull && live ? c.ledError : c.stroke} />
          </>
        )}

        {/* the fixed shell right of the drum */}
        <Rect x={110} y={24} width={115} height={128} rx={44} fill="url(#shell)" stroke={c.stroke} strokeWidth={1.4} />

        {/* the drum's front: the hood, with the orange tag on its left */}
        <Rect x={15} y={86} width={8} height={22} rx={3} fill={offline ? c.steelShade : ORANGE} />
        <Rect x={HOOD.x} y={HOOD.y} width={HOOD.w} height={HOOD.h} rx={HOOD.r} fill="url(#shell)" stroke={c.stroke} strokeWidth={1.5} />

        {/* the opening, turning with the drum; the hood hides it once it is round the back */}
        <G clipPath="url(#hood)">
          <AnimatedG animatedProps={drumProps}>
            {problem ? (
              <AnimatedRect
                animatedProps={blinkProps}
                x={OPENING.x - 7}
                y={OPENING.y - 7}
                width={OPENING.w + 14}
                height={OPENING.h + 14}
                rx={OPENING.r + 7}
                fill="none"
                stroke={c.ledError}
                strokeWidth={5}
              />
            ) : null}
            {/* the rim */}
            <Rect
              x={OPENING.x - 4}
              y={OPENING.y - 4}
              width={OPENING.w + 8}
              height={OPENING.h + 8}
              rx={OPENING.r + 4}
              fill={c.body}
              stroke={c.stroke}
              strokeWidth={1.4}
            />
            <G clipPath="url(#opening)">
              <Rect x={OPENING.x} y={OPENING.y} width={OPENING.w} height={OPENING.h} fill="url(#inside)" />
              {/* the green honeycomb sieve across the back */}
              <Path d={SIEVE_PATH} fill={offline ? c.steelShade : SIEVE_GREEN} />
              <G clipPath="url(#sieve)">
                {SIEVE_HOLES.map(([x, y], i) => (
                  <Circle key={i} cx={x} cy={y} r={2.1} fill="#1C5E41" opacity={offline ? 0.4 : 0.7} />
                ))}
              </G>
              {lit ? (
                <AnimatedRect
                  animatedProps={glowProps}
                  x={OPENING.x}
                  y={OPENING.y}
                  width={OPENING.w}
                  height={OPENING.h}
                  fill="url(#glow)"
                />
              ) : null}
              {/* the litter bed */}
              <G opacity={known ? 1 : 0.35}>
                <Path
                  d={`M ${OPENING.x} ${surface} Q ${OPENING.x + OPENING.w / 2} ${surface - 5} ${OPENING.x + OPENING.w} ${surface} V ${floor + 6} H ${OPENING.x} Z`}
                  fill={c.litter}
                />
                {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                  <Circle
                    key={i}
                    cx={OPENING.x + 12 + i * 14}
                    cy={surface + 5 + (i % 2) * 4}
                    r={1.6}
                    fill={c.litterDark}
                  />
                ))}
              </G>
              {/* a cat in the box: head and ears above the litter */}
              {occupied && live ? (
                <G>
                  <Path d="M 82 128 L 89 104 L 99 122 Z M 120 128 L 113 104 L 103 122 Z" fill={c.cat} />
                  <Ellipse cx={101} cy={134} rx={26} ry={17} fill={c.cat} />
                  <Ellipse cx={92} cy={130} rx={3.2} ry={4} fill="#D8F0A8" />
                  <Ellipse cx={110} cy={130} rx={3.2} ry={4} fill="#D8F0A8" />
                </G>
              ) : null}
              {mist ? [0, 1, 2].map((i) => <Puff key={i} t={mistT} delay={i / 3} x={88 + i * 12} />) : null}
            </G>
          </AnimatedG>
        </G>

        {/* display and its two buttons, below the right shell */}
        <Circle cx={175} cy={136} r={2.6} fill={c.bodyShade} stroke={c.stroke} strokeWidth={0.8} />
        <Circle cx={175} cy={144} r={2.6} fill={c.bodyShade} stroke={c.stroke} strokeWidth={0.8} />
        <Rect x={181} y={131} width={15} height={15} rx={3.5} fill={c.dark} />
        {problem ? (
          <AnimatedRect animatedProps={blinkProps} x={185} y={136.5} width={7} height={4} rx={2} fill={c.ledError} />
        ) : (
          <Rect x={185} y={136.5} width={7} height={4} rx={2} fill={led} />
        )}
      </Svg>

      {showBadge ? (
        <View
          style={{
            position: 'absolute',
            left: size * (216 / 240) - badgeSize / 2,
            top: size * (22 / 240) - badgeSize / 2,
            width: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize / 2,
            backgroundColor: badge.color,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 2,
            borderColor: 'rgba(255,255,255,0.9)',
          }}
        >
          <badge.icon size={badgeSize * 0.55} color="#FFFFFF" strokeWidth={2.4} />
        </View>
      ) : null}
    </View>
  );
}
