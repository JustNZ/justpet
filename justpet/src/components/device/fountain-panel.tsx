/**
 * A fountain's drinking: how often the cats drank each day, from HA's history
 * of the fountain's own drinks-today counter (a CTW3 keeps a drink log; the
 * counter resets at midnight, so a day's figure is its maximum).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PkDevice } from '../../ha/petkit';
import { dailySeries } from '../../ha/history';
import { useHA } from '../../ha/store';
import { ChartCard, DailyBars, RangeSwitch, shortDate } from '../charts';
import { Section } from '../screen';

export function FountainPanel({ device }: { device: PkDevice }) {
  const { t } = useTranslation();
  const { ws } = useHA();
  const [range, setRange] = useState(7);
  const [rows, setRows] = useState<{ label: string; drinks: number }[] | null>(null);
  const key = ['ctw3_drinks_today', 'w5_drinks_today', 'drink_times'].find((k) => device.byKey[k]);
  const entityId = key ? device.byKey[key] : undefined;

  useEffect(() => {
    if (!entityId) return;
    setRows(null);
    void dailySeries(ws, entityId, range, 'max')
      .then((s) => setRows(s.map((p) => ({ label: shortDate(p.date), drinks: p.value ?? 0 }))))
      .catch(() => setRows([]));
  }, [ws, entityId, range]);

  if (!entityId || !rows || !rows.some((r) => r.drinks > 0)) return null;
  const avg = rows.reduce((n, r) => n + r.drinks, 0) / rows.length;

  return (
    <Section title={t('fountain.drinking')}>
      <RangeSwitch value={range} options={[7, 30]} onChange={setRange} label={(n) => t('pet.days', { n })} />
      <ChartCard title={t('fountain.chart')} value={t('pet.perDay', { n: avg.toFixed(1) })} caption={t('fountain.caption')}>
        <DailyBars data={rows} keys={[{ key: 'drinks', colorIndex: 3 }]} />
      </ChartCard>
    </Section>
  );
}
