/**
 * Chart building blocks shared by the pet profile and the device pages:
 * a titled card, a day-range switch and day labels, over PanelUI's charts
 * (which take their colours from the `--color-chart-*` tokens).
 */
import { BarChart, Card, LineChart, Text } from 'panelui-native';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import i18n from '../lib/i18n';

/** `2026-12-04` -> "4.12." / "12/4". */
export function shortDate(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return i18n.language === 'de' ? `${d}.${m}.` : `${m}/${d}`;
}

export function ChartCard({
  title,
  value,
  caption,
  children,
}: {
  title: string;
  /** The headline figure, top right. */
  value?: string;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-3 p-4">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text weight="semibold">{title}</Text>
        {value ? (
          <Text size="lg" weight="bold">
            {value}
          </Text>
        ) : null}
      </View>
      {children}
      {caption ? (
        <Text size="xs" muted>
          {caption}
        </Text>
      ) : null}
    </Card>
  );
}

export function RangeSwitch({
  value,
  options,
  onChange,
  label,
}: {
  value: number;
  options: number[];
  onChange: (n: number) => void;
  label: (n: number) => string;
}) {
  return (
    <View className="flex-row gap-1 self-start rounded-full border border-border bg-card p-1">
      {options.map((n) => (
        <Pressable
          key={n}
          onPress={() => onChange(n)}
          accessibilityRole="button"
          accessibilityState={{ selected: value === n }}
          className={`rounded-full px-3.5 py-1.5 ${value === n ? 'bg-primary' : ''}`}
        >
          <Text size="sm" weight="medium" className={value === n ? 'text-primary-foreground' : 'text-foreground'}>
            {label(n)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

type Row = Record<string, string | number | null>;

/** Beyond a week the axis has room for the day of the month only. */
function compact(data: Row[]): Row[] {
  if (data.length <= 7) return data;
  return data.map((r) => ({ ...r, label: String(r.label ?? '').split(/[./]/).filter(Boolean)[i18n.language === 'de' ? 0 : 1] ?? r.label }));
}

/** A daily bar series; `stacked` takes several keys. */
export function DailyBars({
  data,
  keys,
  stacked = false,
  aspectRatio = 2.4,
}: {
  data: Row[];
  keys: { key: string; colorIndex?: 1 | 2 | 3 | 4 | 5; color?: string }[];
  stacked?: boolean;
  aspectRatio?: number;
}) {
  return (
    <BarChart data={compact(data)} xDataKey="label" stacked={stacked} aspectRatio={aspectRatio} compact={data.length > 14}>
      <BarChart.Grid />
      {keys.map((k) => (
        <BarChart.Bar key={k.key} dataKey={k.key} colorIndex={k.colorIndex} color={k.color} />
      ))}
      <BarChart.XAxis />
      <BarChart.Tooltip />
    </BarChart>
  );
}

/** A daily line, e.g. weight; days without a value are left out. */
export function DailyLine({
  data,
  dataKey,
  aspectRatio = 2.4,
  color,
}: {
  data: Row[];
  dataKey: string;
  aspectRatio?: number;
  /** A series colour of its own, e.g. a cat's (`petColor`); else the theme's. */
  color?: string;
}) {
  const points = compact(data).filter((r) => typeof r[dataKey] === 'number');
  if (points.length < 2) return null;
  const values = points.map((r) => r[dataKey] as number);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // Room above and below the series, relative to its size: grams and kg alike.
  const pad = Math.max((hi - lo) * 0.25, Math.abs(hi) * 0.02, 0.1);
  return (
    <LineChart data={points} xDataKey="label" aspectRatio={aspectRatio} yDomain={[lo - pad, hi + pad]} curve="monotone">
      <LineChart.Grid />
      <LineChart.Area dataKey={dataKey} color={color} />
      <LineChart.Line dataKey={dataKey} color={color} />
      <LineChart.XAxis />
      <LineChart.Tooltip />
    </LineChart>
  );
}
