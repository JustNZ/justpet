/** How an entity's state reads to a person, in the UI language. */
import type { EntityState } from '../ha/entities';
import { domainOf } from '../ha/entities';
import i18n, { locale } from './i18n';

/** "5 minutes ago", "yesterday", "in 2 hours". */
export function relativeTime(date: Date | number, now = Date.now()): string {
  const ms = (typeof date === 'number' ? date : date.getTime()) - now;
  const abs = Math.abs(ms);
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  if (abs < min) return i18n.t('format.justNow');
  if (abs < hour) return rtf.format(Math.round(ms / min), 'minute');
  if (abs < day) return rtf.format(Math.round(ms / hour), 'hour');
  if (abs < 30 * day) return rtf.format(Math.round(ms / day), 'day');
  return new Date(now + ms).toLocaleDateString(locale());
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
    const n = new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(num);
    return unit ? `${n} ${unit}` : n;
  }
  return s.state;
}
