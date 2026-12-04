/**
 * Choosing a day on the timeline: the chosen day's week to tap (PanelUI's
 * WeekStrip), a fling over it for the week before or after, and a calendar
 * for anything further back.
 *
 * Each day in the strip carries what happened on it, as dots: litter visits,
 * meals, and soft stool in amber -- summed over every cat from the add-on's
 * per-pet history, so a quiet day or a worrying one stands out before it is
 * opened. Days to come cannot be picked; the add-on keeps events for at least
 * 31 days, so that is how far back the calendar reaches.
 */
import { LucideCalendarDays } from 'lucide-react-native';
import { DatePicker, Text, WeekStrip, type WeekStripMarks, type WeekStripTone } from 'panelui-native';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';
import { useCSSVariable } from 'uniwind';
import { useAddon } from '../../addon/store';
import type { PetDay } from '../../addon/types';
import { locale } from '../../lib/i18n';
import { dayLabel, isoDay } from './present';

const STRIP_DAYS = 28;
/** The add-on never prunes events younger than this (`retention.EVENTS_MIN_DAYS`). */
const HISTORY_DAYS = 31;

function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date: Date, n: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

/** Every cat's days summed into one household day, keyed by `YYYY-MM-DD`. */
function useHouseholdDays(): Map<string, { visits: number; meals: number; soft: number }> {
  const { status, pets, petHistory } = useAddon();
  const [days, setDays] = useState(new Map<string, { visits: number; meals: number; soft: number }>());

  useEffect(() => {
    if (status !== 'ready' || !pets.length) return;
    let cancelled = false;
    void Promise.all(pets.map((p) => petHistory(p.id, STRIP_DAYS).catch(() => null))).then((all) => {
      if (cancelled) return;
      const out = new Map<string, { visits: number; meals: number; soft: number }>();
      for (const h of all) {
        for (const d of (h?.days ?? []) as PetDay[]) {
          const cur = out.get(d.date) ?? { visits: 0, meals: 0, soft: 0 };
          cur.visits += d.visits;
          // Meals are counted per feeder a cat is assigned to; two cats sharing
          // one would double them, but a dot only asks "were there any".
          cur.meals += d.meals;
          cur.soft += d.soft_stools;
          out.set(d.date, cur);
        }
      }
      setDays(out);
    });
    return () => {
      cancelled = true;
    };
  }, [status, pets, petHistory]);

  return days;
}

/**
 * What a dot under a day means, and the colour it is drawn in. Litter in the
 * app's accent; food in blue rather than green, which sat too close to the
 * teal to tell apart; soft stool in amber, the colour every warning uses.
 */
const MARKS = [
  { field: 'visits', tone: 'primary', token: '--color-primary', label: 'timeline.legendLitter' },
  { field: 'meals', tone: 'info', token: '--color-info', label: 'timeline.legendFood' },
  { field: 'soft', tone: 'warning', token: '--color-warning', label: 'timeline.legendSoft' },
] as const satisfies readonly {
  field: 'visits' | 'meals' | 'soft';
  tone: WeekStripTone;
  token: string;
  label: string;
}[];

function LegendDot({ token, label }: { token: string; label: string }) {
  const color = useCSSVariable(token) as string | undefined;
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      <Text size="xs" muted>
        {label}
      </Text>
    </View>
  );
}

export function DayStrip({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const { t } = useTranslation();
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const selected = parseDay(day);
  const household = useHouseholdDays();

  const dotsOf = (date: Date): WeekStripTone[] => {
    const d = household.get(isoDay(date));
    if (!d) return [];
    return MARKS.filter((m) => d[m.field] > 0).map((m) => m.tone);
  };
  const marks = (date: Date): WeekStripMarks | undefined => {
    const dots = dotsOf(date);
    return dots.length ? { dots } : undefined;
  };

  // The legend names only what the week on screen actually shows.
  const monday = addDays(selected, -((selected.getDay() + 6) % 7));
  const shown = new Set<WeekStripTone>();
  for (let i = 0; i < 7; i++) dotsOf(addDays(monday, i)).forEach((tone) => shown.add(tone));

  // A week at a time: the chosen day's week, filling the row. A fling over the
  // strip moves a week (keeping the weekday, never past today); the calendar
  // reaches further back.
  const moveWeek = (by: number) => {
    const next = addDays(selected, by * 7);
    onChange(isoDay(next > today ? today : next));
  };
  const swipe = Gesture.Race(
    Gesture.Fling()
      .direction(1)
      .onEnd(() => runOnJS(moveWeek)(-1)),
    Gesture.Fling()
      .direction(2)
      .onEnd(() => runOnJS(moveWeek)(1)),
  );

  return (
    <GestureDetector gesture={swipe}>
      <View>
        <WeekStrip
          week={selected}
          value={selected}
          today={today}
          locale={locale()}
          weekStartsOn={1}
          onValueChange={(d) => onChange(isoDay(d))}
          disabled={(d) => d > today}
          marks={marks}
        />
        {shown.size ? (
          <View className="flex-row justify-center gap-4 pt-1">
            {MARKS.filter((m) => shown.has(m.tone)).map((m) => (
              <LegendDot key={m.tone} token={m.token} label={t(m.label)} />
            ))}
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

/** The header's calendar button: today's label, a calendar for older days. */
export function DayCalendar({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const { t } = useTranslation();
  const fg = useCSSVariable('--color-foreground') as string | undefined;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <DatePicker
      selected={parseDay(day)}
      onSelect={(d) => d && onChange(isoDay(d as Date))}
      maxDate={today}
      minDate={addDays(today, -(HISTORY_DAYS + 59))}
      presentation="bottom-sheet"
      locale={locale()}
      weekStartsOn={1}
    >
      <Pressable
        className="flex-row items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2"
        accessibilityRole="button"
        accessibilityLabel={t('timeline.pickDay')}
      >
        <LucideCalendarDays size={16} color={fg} />
        <Text size="sm" weight="semibold">
          {dayLabel(day)}
        </Text>
      </Pressable>
    </DatePicker>
  );
}
