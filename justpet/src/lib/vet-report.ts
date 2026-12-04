/**
 * A vet report: one cat's last days on one page, as a PDF to share.
 *
 * Built from the add-on's per-pet history (`api/pets/{id}/history`) -- the
 * same visits, weights and stool findings the app shows -- printed with
 * expo-print and handed to the share sheet. Self-contained HTML: no fonts or
 * images to fetch, so it renders the same offline.
 */
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { PetDay } from '../addon/types';
import i18n, { locale } from './i18n';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function kg(grams: number | null): string {
  if (grams === null) return '–';
  const v = (grams / 1000).toFixed(2);
  return `${i18n.language === 'de' ? v.replace('.', ',') : v} kg`;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function reportHtml(name: string, days: PetDay[], signs: string[]): string {
  const t = i18n.t.bind(i18n);
  const weights = days.map((d) => d.weight).filter((w): w is number => w !== null);
  const visits = days.reduce((n, d) => n + d.visits, 0);
  const analysed = days.reduce((n, d) => n + d.analysed, 0);
  const soft = days.reduce((n, d) => n + d.soft_stools, 0);
  const hard = days.reduce((n, d) => n + d.hard_stools, 0);
  const urine = days.reduce((n, d) => n + d.urine_clumps, 0);
  const grams = days.reduce((n, d) => n + d.grams, 0);
  const first = days[0]?.date ?? '';
  const last = days[days.length - 1]?.date ?? '';
  const firstW = weights[0] ?? null;
  const lastW = weights[weights.length - 1] ?? null;
  const change = firstW && lastW ? ((lastW - firstW) / firstW) * 100 : null;
  const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale());

  const rows = [...days]
    .reverse()
    .map(
      (d) => `<tr>
        <td>${esc(date(d.date))}</td>
        <td class="n">${d.visits}</td>
        <td class="n">${esc(kg(d.weight))}</td>
        <td class="n">${d.analysed ? d.soft_stools : '–'}</td>
        <td class="n">${d.analysed ? d.hard_stools : '–'}</td>
        <td class="n">${d.analysed ? d.urine_clumps : '–'}</td>
        <td class="n">${d.meals ? `${d.meals} · ${Math.round(d.grams)} g` : '–'}</td>
      </tr>`,
    )
    .join('');

  const stat = (label: string, value: string) =>
    `<div class="stat"><div class="v">${esc(value)}</div><div class="l">${esc(label)}</div></div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #1f2933; margin: 32px; }
    h1 { font-size: 26px; margin: 0; } .sub { color: #66788a; margin: 4px 0 24px; }
    .stats { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
    .stat { border: 1px solid #d9e2ec; border-radius: 12px; padding: 10px 14px; min-width: 120px; }
    .stat .v { font-size: 18px; font-weight: 700; } .stat .l { font-size: 11px; color: #66788a; }
    .signs { background: #fff7e6; border: 1px solid #f5c26b; border-radius: 12px; padding: 10px 14px; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 6px 8px; border-bottom: 1px solid #e4e7eb; text-align: left; }
    th { color: #66788a; font-weight: 600; } td.n, th.n { text-align: right; }
    .foot { color: #9aa5b1; font-size: 10px; margin-top: 18px; }
  </style></head><body>
    <h1>${esc(t('report.title', { name }))}</h1>
    <div class="sub">${esc(t('report.period', { from: date(first), to: date(last), n: days.length }))}</div>
    <div class="stats">
      ${stat(t('report.weightTypical'), kg(median(weights)))}
      ${stat(t('report.weightChange'), change === null ? '–' : `${change > 0 ? '+' : ''}${change.toFixed(1)} %`)}
      ${stat(t('report.visitsPerDay'), (visits / Math.max(1, days.length)).toFixed(1))}
      ${analysed ? stat(t('report.softStools'), `${soft} / ${analysed}`) : ''}
      ${analysed ? stat(t('report.urineClumps'), String(urine)) : ''}
      ${grams ? stat(t('report.foodPerDay'), `${Math.round(grams / days.length)} g`) : ''}
    </div>
    ${signs.length ? `<div class="signs"><b>${esc(t('report.signs'))}</b><br>${signs.map(esc).join('<br>')}</div>` : ''}
    <table><thead><tr>
      <th>${esc(t('report.colDate'))}</th><th class="n">${esc(t('report.colVisits'))}</th>
      <th class="n">${esc(t('report.colWeight'))}</th><th class="n">${esc(t('report.colSoft'))}</th>
      <th class="n">${esc(t('report.colFirm'))}</th><th class="n">${esc(t('report.colUrine'))}</th>
      <th class="n">${esc(t('report.colFood'))}</th>
    </tr></thead><tbody>${rows}</tbody></table>
    <div class="foot">${esc(t('report.foot', { hard }))}</div>
  </body></html>`;
}

export async function shareVetReport(name: string, days: PetDay[], signs: string[]): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html: reportHtml(name, days, signs) });
  await Sharing.shareAsync(uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: i18n.t('report.title', { name }),
  });
}
