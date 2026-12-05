/**
 * The round badge in a device illustration's top-right corner.
 *
 * A device picture has to say its state at 112 px on a tile, in a still
 * frame, with Reduce Motion on -- a small status light does not. The badge
 * names the KIND of state (busy, a problem, needs care, offline) with one
 * icon; the picture itself shows the detail. Every device uses the same
 * colours for the same kind, so red means the same on a feeder as on a box.
 */
import type { LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';

export interface Badge {
  icon: LucideIcon;
  color: string;
}

export const BADGE_COLORS = {
  /** Something is wrong: an error, a jam, a full bin, a pump fault. */
  problem: '#E5484D',
  /** Needs the owner soon: food or water low, a bin out, a filter due. */
  warn: '#E8A317',
  /** Working as it should: turning, feeding. */
  busy: '#14A38B',
  /** A cat is at it right now. */
  cat: '#7C5CDB',
  water: '#2F86BC',
  light: '#D99A1E',
  service: '#64748B',
  offline: '#6B7280',
} as const;

/** Below this size (a list row's thumbnail) the badge is unreadable; the row says it in words. */
const MIN_ART_SIZE = 80;

export function ArtBadge({ badge, size }: { badge: Badge | null; size: number }) {
  if (!badge || size < MIN_ART_SIZE) return null;
  const d = Math.min(Math.max(size * 0.2, 22), 44);
  const Icon = badge.icon;
  return (
    <View
      style={{
        position: 'absolute',
        left: size * (216 / 240) - d / 2,
        top: size * (22 / 240) - d / 2,
        width: d,
        height: d,
        borderRadius: d / 2,
        backgroundColor: badge.color,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.9)',
      }}
    >
      <Icon size={d * 0.55} color="#FFFFFF" strokeWidth={2.4} />
    </View>
  );
}
