/**
 * How a timeline session reads: its icon, tone and title, and the small
 * formatting helpers the card and the event page share.
 *
 * Titles come from the session's kind in the UI language; the add-on's own
 * decoded label (English, firmware-precise -- "Manual cleaning completed")
 * stays available as the subtitle.
 */
import {
  LucideActivity,
  LucideCat,
  LucideDroplets,
  LucideInfo,
  LucideSparkles,
  LucideToilet,
  LucideTriangleAlert,
  LucideUtensilsCrossed,
  type LucideIcon,
} from 'lucide-react-native';
import type { MediaSlots, TimelineSession } from '../../addon/types';
import { translateLabel } from '../../lib/event-labels';
import i18n from '../../lib/i18n';

export type KindTone = 'primary' | 'info' | 'success' | 'warning' | 'danger' | 'muted';

const KINDS: Record<string, { icon: LucideIcon; tone: KindTone }> = {
  visit: { icon: LucideToilet, tone: 'primary' },
  toilet_visit: { icon: LucideToilet, tone: 'primary' },
  cleaning: { icon: LucideSparkles, tone: 'info' },
  pet: { icon: LucideCat, tone: 'primary' },
  feeding: { icon: LucideUtensilsCrossed, tone: 'success' },
  drinking: { icon: LucideDroplets, tone: 'info' },
  error: { icon: LucideTriangleAlert, tone: 'danger' },
  motion: { icon: LucideActivity, tone: 'muted' },
  system: { icon: LucideInfo, tone: 'muted' },
  other: { icon: LucideInfo, tone: 'muted' },
};

export const TONE_VAR: Record<KindTone, string> = {
  primary: '--color-primary',
  info: '--color-info',
  success: '--color-success',
  warning: '--color-warning',
  danger: '--color-destructive',
  muted: '--color-muted-foreground',
};

export function kindOf(s: TimelineSession) {
  return KINDS[s.kind] ?? KINDS.other;
}

export function titleOf(s: TimelineSession): string {
  if (s.kind === 'visit') {
    return s.pet_name
      ? i18n.t('timeline.visitBy', { name: s.pet_name })
      : i18n.t('timeline.visitUnknown');
  }
  if (s.kind === 'pet' && s.pet_name) return i18n.t('timeline.petSeen', { name: s.pet_name });
  return i18n.t(`timeline.kinds.${s.kind}`, {
    defaultValue: translateLabel(s.label) ?? i18n.t('timeline.kinds.other'),
  });
}

/** The add-on's precise label, when it says more than the title. */
export function subtitleOf(s: TimelineSession): string | null {
  if (s.kind === 'visit' || !s.label) return null;
  const label = translateLabel(s.label);
  // An unknown kind already falls back to the label as its title.
  return label === titleOf(s) ? null : label;
}

/** "14:05" from epoch seconds, without Intl (see lib/format.ts). */
export function hhmm(ts: number, seconds = false): string {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return seconds ? `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` : `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function duration(sec: number): string {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** Grams -> "4,21 kg" / "4.21 kg". */
export function kilos(grams: number): string {
  const v = (grams / 1000).toFixed(2);
  return `${i18n.language === 'de' ? v.replace('.', ',') : v} kg`;
}

export function facts(s: TimelineSession): string[] {
  const out: string[] = [];
  if (s.duration_sec != null) out.push(duration(s.duration_sec));
  if (s.weight != null && s.weight > 0) out.push(kilos(s.weight));
  return out;
}

export function hasVideo(m: MediaSlots | null | undefined): boolean {
  return !!(m && (m.highlight_url || m.playback_url || m.preview_url));
}

/** The still to show on a card: a poster, else a frame of the video. */
export function thumbPath(m: MediaSlots | null | undefined): string | null {
  if (!m) return null;
  return m.snapshot_url ?? m.highlight_url ?? m.playback_url ?? m.preview_url ?? null;
}

// --- days ---------------------------------------------------------------------

/** `YYYY-MM-DD` in local time -- the format `local_day_bounds` parses. */
export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + by));
}

/** "Today", "Yesterday", or "Mon, 1 Dec". */
export function dayLabel(day: string): string {
  const today = isoDay(new Date());
  if (day === today) return i18n.t('timeline.today');
  if (day === shiftDay(today, -1)) return i18n.t('timeline.yesterday');
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const wd = (i18n.t('timeline.weekdays', { returnObjects: true }) as string[])[date.getDay()];
  const mo = (i18n.t('timeline.months', { returnObjects: true }) as string[])[date.getMonth()];
  return i18n.language === 'de' ? `${wd}, ${d}. ${mo}` : `${wd}, ${d} ${mo}`;
}
