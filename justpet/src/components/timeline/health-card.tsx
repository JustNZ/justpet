/**
 * What the litter box saw after a visit, as an owner wants to read it:
 * only the findings that are there, and the urine pH on a scale rather than
 * as a bare number.
 *
 * The scale runs 5-9 in the colours of PetKit's indicator litter (orange is
 * acidic, blue alkaline) with the usual range for a cat, 6-7, marked. Each
 * waste photo's own reading sits under it as a dot. A reading that looks like
 * the box's neutral default -- exactly 7.0 everywhere, which is what clay
 * litter gives (`events/litter_analysis.py` in the add-on) -- is dimmed and
 * says so, rather than presented as a measurement.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { LucideCircleCheck, LucideDroplet, LucideInfo, type LucideIcon } from 'lucide-react-native';
import { Card, Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import type { LitterAnalysis } from '../../addon/types';

const PH_MIN = 5;
const PH_MAX = 9;
const USUAL_LOW = 6;
const USUAL_HIGH = 7;

/** The indicator litter's own palette: acidic orange, neutral green, alkaline blue. */
const PH_COLORS = ['#F97316', '#FACC15', '#22C55E', '#14B8A6', '#3B82F6'] as const;

const pos = (ph: number) => `${(Math.max(PH_MIN, Math.min(PH_MAX, ph)) - PH_MIN) / (PH_MAX - PH_MIN) * 100}%` as const;

/** Exactly 7.0 on every reading: the box's neutral default on ordinary litter. */
export function phLooksDefault(a: LitterAnalysis): boolean {
  const all = [a.ph, ...a.ph_readings].filter((v): v is number => typeof v === 'number');
  return all.length > 0 && all.every((v) => v === 7);
}

/** One finding as a tinted pill; `icon` absent means a plain dot (stool --
 *  no stool glyph in the icon set reads well at this size). */
function Finding({ icon: Icon, label, tone }: { icon?: LucideIcon; label: string; tone: string }) {
  const color = useCSSVariable(tone) as string | undefined;
  return (
    <View
      className="flex-row items-center gap-2 rounded-full border px-3 py-2"
      style={{ borderColor: color ? `${color}55` : undefined, backgroundColor: color ? `${color}1A` : undefined }}
    >
      {Icon ? (
        <Icon size={16} color={color} />
      ) : (
        <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: color }} />
      )}
      <Text size="sm" weight="semibold">
        {label}
      </Text>
    </View>
  );
}

function PhScale({ a }: { a: LitterAnalysis }) {
  const { t, i18n } = useTranslation();
  const [fg, muted, border] = useCSSVariable([
    '--color-foreground',
    '--color-muted-foreground',
    '--color-background',
  ]) as string[];
  const ph = a.ph as number;
  const unreliable = phLooksDefault(a);
  const zone = ph < USUAL_LOW ? 'acidic' : ph > USUAL_HIGH ? 'alkaline' : 'usual';
  const value = i18n.language === 'de' ? ph.toFixed(1).replace('.', ',') : ph.toFixed(1);

  return (
    <View className="gap-2">
      <View className="flex-row items-baseline justify-between">
        <Text weight="semibold">{t('event.health_ph')}</Text>
        <Text size="lg" weight="bold" style={{ opacity: unreliable ? 0.5 : 1 }}>
          {value}
        </Text>
      </View>

      <View style={{ opacity: unreliable ? 0.45 : 1 }}>
        {/* the bar, with the usual range outlined on it */}
        <View className="h-3 overflow-hidden rounded-full">
          <LinearGradient colors={PH_COLORS} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </View>
        <View
          className="absolute top-0 h-3 rounded-full border-2"
          style={{
            left: pos(USUAL_LOW),
            width: `${((USUAL_HIGH - USUAL_LOW) / (PH_MAX - PH_MIN)) * 100}%`,
            borderColor: fg,
            opacity: 0.35,
          }}
        />
        {/* the reading */}
        <View
          className="absolute h-5 w-5 rounded-full border-[3px]"
          style={{ left: pos(ph), top: -4, marginLeft: -10, backgroundColor: fg, borderColor: border }}
        />
        {/* one dot per waste photo */}
        <View className="mt-2 h-2">
          {a.ph_readings.map((r, i) => (
            <View
              key={i}
              className="absolute h-1.5 w-1.5 rounded-full"
              style={{ left: pos(r), marginLeft: -3 + i * 0.5, backgroundColor: muted }}
            />
          ))}
        </View>
        <View className="flex-row justify-between">
          {[5, 6, 7, 8, 9].map((n) => (
            <Text key={n} size="xs" muted>
              {n}
            </Text>
          ))}
        </View>
      </View>

      {unreliable ? (
        <View className="flex-row gap-2">
          <LucideInfo size={14} color={muted} style={{ marginTop: 2 }} />
          <Text size="xs" muted className="flex-1">
            {t('event.phDefault')}
          </Text>
        </View>
      ) : (
        <Text size="sm" muted>
          {t(`event.phZone.${zone}`)}
        </Text>
      )}
    </View>
  );
}

export function HealthCard({ a }: { a: LitterAnalysis }) {
  const { t } = useTranslation();
  const success = useCSSVariable('--color-success') as string | undefined;

  // Only what was found: a zero is not a finding.
  const findings: { key: string; icon?: LucideIcon; label: string; tone: string }[] = [];
  if (a.soft_stools > 0)
    findings.push({ key: 'soft', label: t('event.findSoft', { n: a.soft_stools }), tone: '--color-warning' });
  if (a.hard_stools > 0)
    findings.push({ key: 'hard', label: t('event.findHard', { n: a.hard_stools }), tone: '--color-muted-foreground' });
  if (a.urine_clumps > 0)
    findings.push({ key: 'urine', icon: LucideDroplet, label: t('event.findUrine', { n: a.urine_clumps }), tone: '--color-info' });

  return (
    <Card className="gap-4 p-4">
      {findings.length ? (
        <View className="flex-row flex-wrap gap-2">
          {findings.map((f) => (
            <Finding key={f.key} icon={f.icon} label={f.label} tone={f.tone} />
          ))}
        </View>
      ) : (
        <View className="flex-row items-center gap-2">
          <LucideCircleCheck size={18} color={success} />
          <Text>{t('event.findNothing')}</Text>
        </View>
      )}
      {a.ph !== null ? <PhScale a={a} /> : null}
    </Card>
  );
}
