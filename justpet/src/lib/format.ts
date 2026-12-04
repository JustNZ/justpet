/** How an entity's state reads to a person, in the UI language. */
import type { EntityState } from '../ha/entities';
import { domainOf } from '../ha/entities';
import i18n, { locale } from './i18n';

/**
 * "5 min ago", "yesterday", "in 2 h".
 *
 * Hand-rolled on purpose: Hermes ships no `Intl.RelativeTimeFormat` (calling
 * it throws "undefined cannot be used as a constructor"), and `Intl.PluralRules`
 * is not something to rely on either, so the strings avoid plural forms.
 */
export function relativeTime(date: Date | number, now = Date.now()): string {
  const ms = (typeof date === 'number' ? date : date.getTime()) - now;
  const past = ms <= 0;
  const abs = Math.abs(ms);
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  if (abs < min) return i18n.t('format.justNow');
  if (abs < hour) return i18n.t(past ? 'format.minutesAgo' : 'format.inMinutes', { n: Math.round(abs / min) });
  if (abs < day) return i18n.t(past ? 'format.hoursAgo' : 'format.inHours', { n: Math.round(abs / hour) });
  const days = Math.round(abs / day);
  if (days === 1) return i18n.t(past ? 'format.yesterday' : 'format.tomorrow');
  if (days < 30) return i18n.t(past ? 'format.daysAgo' : 'format.inDays', { n: days });
  return new Date(now + ms).toLocaleDateString(locale());
}

function formatNumber(num: number): string {
  try {
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(num);
  } catch {
    return String(Math.round(num * 100) / 100);
  }
}

function formatDuration(value: number, unit: string | undefined): string {
  const seconds = unit === 'min' ? value * 60 : unit === 'h' ? value * 3600 : value;
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return s ? `${m} min ${s} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function binaryLabel(deviceClass: string | undefined, on: boolean): string {
  const pair = deviceClass
    ? (i18n.t(`format.binary.${deviceClass}`, { returnObjects: true, defaultValue: null }) as unknown)
    : null;
  if (Array.isArray(pair) && pair.length === 2) return String(on ? pair[0] : pair[1]);
  return i18n.t(on ? 'format.on' : 'format.off');
}

export function formatState(s: EntityState | undefined): string {
  if (!s) return '–';
  if (s.state === 'unavailable') return i18n.t('format.unavailable');
  if (s.state === 'unknown' || s.state === '') return '–';
  const domain = domainOf(s.entity_id);
  const dc: string | undefined = s.attributes.device_class;
  const unit: string | undefined = s.attributes.unit_of_measurement;

  if (domain === 'binary_sensor') return binaryLabel(dc, s.state === 'on');
  if (domain === 'switch' || domain === 'light' || domain === 'fan') {
    return i18n.t(s.state === 'on' ? 'format.on' : 'format.off');
  }
  if (domain === 'event') {
    const type = s.attributes.event_type;
    const when = Date.parse(s.state);
    return Number.isNaN(when) ? String(type ?? s.state) : `${type ?? ''} · ${relativeTime(when)}`.trim();
  }
  if (dc === 'timestamp' || domain === 'button') {
    const when = Date.parse(s.state);
    if (!Number.isNaN(when)) return relativeTime(when);
  }
  const num = Number(s.state);
  if (s.state.trim() !== '' && !Number.isNaN(num)) {
    if (dc === 'duration') return formatDuration(num, unit);
    const n = formatNumber(num);
    return unit ? `${n} ${unit}` : n;
  }
  return s.state;
}
