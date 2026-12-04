/**
 * The add-on's event labels in the UI language.
 *
 * The add-on writes them in English, firmware-precise, from a small grammar
 * (`events/decode.py::event_label`): a code's own label ("Eating started"),
 * or for a finished operation "<trigger> <operation> <outcome>" ("Manual
 * deodorizing completed"), optionally with a cause in parentheses. This
 * translates that grammar piece by piece; anything it does not know stays as
 * the add-on wrote it, which is always better than a wrong translation.
 */
import i18n from './i18n';

const DE_LABELS: Record<string, string> = {
  'appeared': 'Aufgetaucht',
  'bagging done': 'Beutel verschlossen',
  'cleaning done': 'Reinigung fertig',
  'deodorant reset done': 'Duftspender zurückgesetzt',
  'deodorizing done': 'Desodorierung fertig',
  'deodorizing': 'Desodoriert',
  'detection result': 'Erkennungsergebnis',
  'drinking done': 'Trinken beendet',
  'drinking started': 'Trinken begonnen',
  'dumping done': 'Streu geleert',
  'eating done': 'Fressen beendet',
  'eating started': 'Fressen begonnen',
  'error cleared': 'Störung behoben',
  'error': 'Störung',
  'feeding cancelled': 'Fütterung abgebrochen',
  'feeding done': 'Fütterung fertig',
  'feeding started': 'Fütterung begonnen',
  'flush done': 'Spülung fertig',
  'leveling done': 'Streu geebnet',
  'light cycle done': 'Lichtzyklus fertig',
  'light cycle': 'Lichtzyklus',
  'litter correction done': 'Streukorrektur fertig',
  'litter emptied': 'Streu geleert',
  'litter level corrected': 'Streustand korrigiert',
  'mechanism started': 'Mechanik gestartet',
  'motion detected': 'Bewegung erkannt',
  'pet detected': 'Katze erkannt',
  'pet entered': 'Katze hinein',
  'pet left the area': 'Katze weggegangen',
  'pet left': 'Katze heraus',
  'pet nearby': 'Katze in der Nähe',
  'recording event': 'Aufnahme',
  'refill done': 'Nachgefüllt',
  'reset done': 'Zurückgesetzt',
  'toilet visit': 'Klobesuch',
  'water change done': 'Wasser gewechselt',
  'weight check': 'Wiegung',
  'work paused': 'Pausiert',
  'work resumed': 'Fortgesetzt',
  'work started': 'Gestartet',
};

const DE_TRIGGER: Record<string, string> = {
  auto: 'Automatisch',
  periodic: 'Geplant',
  manual: 'Manuell',
};

const DE_NOUN: Record<string, string> = {
  'bagging': 'Beutelverschluss',
  'changing the water': 'Wasserwechsel',
  'cleaning': 'Reinigung',
  'deodorant reset': 'Duftspender-Reset',
  'deodorizing': 'Desodorierung',
  'drinking': 'Trinken',
  'eating': 'Fressen',
  'feeding': 'Fütterung',
  'flushing': 'Spülung',
  'leveling': 'Streu-Ebnung',
  'light cycle': 'Lichtzyklus',
  'litter correction': 'Streukorrektur',
  'litter empty': 'Streu-Leerung',
  'melt cycle': 'Schmelzzyklus',
  'refilling': 'Nachfüllen',
  'reset': 'Reset',
  'light on': 'Licht an',
  'light off': 'Licht aus',
};

/** Grammatical gender, for the adjective ending: feminine unless listed. */
const DE_GENDER: Record<string, 'm' | 'n'> = {
  'bagging': 'm',
  'changing the water': 'm',
  'deodorant reset': 'm',
  'light cycle': 'm',
  'melt cycle': 'm',
  'reset': 'm',
  'drinking': 'n',
  'eating': 'n',
  'refilling': 'n',
};
const ENDING = { f: 'e', m: 'er', n: 'es' } as const;

const DE_OUTCOME: Record<string, string> = {
  'completed': 'abgeschlossen',
  'terminated': 'beendet',
  'failed': 'fehlgeschlagen',
  'canceled': 'abgebrochen',
  'cancelled': 'abgebrochen',
  'stopped (bin full)': 'gestoppt (Behälter voll)',
  'canceled (kitten mode)': 'abgebrochen (Kätzchen-Modus)',
  'blocked (outlet obstructed)': 'blockiert (Auswurf verstopft)',
  'failed (nothing dispensed)': 'fehlgeschlagen (nichts ausgegeben)',
  'skipped (hoppers empty)': 'übersprungen (Behälter leer)',
  'skipped (bowl not empty)': 'übersprungen (Napf nicht leer)',
  'failed (empty run)': 'fehlgeschlagen (Leerlauf)',
};

function translateDe(label: string): string {
  // A cause the add-on appends, " (…)", stays untranslated: it names a fault.
  const lower = label.toLowerCase();
  if (DE_LABELS[lower]) return DE_LABELS[lower];

  const words = lower.split(' ');
  const trigger = DE_TRIGGER[words[0]];
  const rest = trigger ? words.slice(1).join(' ') : lower;

  // Longest operation name first ("light cycle" before "light").
  for (const noun of Object.keys(DE_NOUN).sort((a, b) => b.length - a.length)) {
    if (rest === noun) return trigger ? `${DE_NOUN[noun]} (${trigger.toLowerCase()})` : DE_NOUN[noun];
    if (rest.startsWith(`${noun} `)) {
      const outcome = rest.slice(noun.length + 1);
      const out = DE_OUTCOME[outcome];
      if (!out) break;
      if (!trigger) return `${DE_NOUN[noun]} ${out}`;
      return `${trigger}${ENDING[DE_GENDER[noun] ?? 'f']} ${DE_NOUN[noun]} ${out}`;
    }
  }
  if (trigger && DE_NOUN[rest]) return `${DE_NOUN[rest]} (${trigger.toLowerCase()})`;
  return label;
}

export function translateLabel(label: string | null | undefined): string | null {
  if (!label) return label ?? null;
  if (i18n.language !== 'de') return label;
  const whole = translateDe(label);
  if (whole !== label) return whole;
  // A fault cause the add-on appended -- " (hall sensor (L))" -- stays as the
  // device named it; the sentence before it is translated on its own.
  const m = /^(.*\S)\s(\((?:[^()]|\([^()]*\))*\))$/.exec(label);
  if (m) {
    const head = translateDe(m[1]);
    if (head !== m[1]) return `${head} ${m[2]}`;
  }
  return label;
}

/**
 * Steps an owner does not need to read about: the light switching itself on
 * or off, a relay or a state report. Shown on the timeline as a quiet line
 * instead of a card.
 */
export function isMinorEvent(kind: string, label: string | null | undefined): boolean {
  if (kind === 'system' || kind === 'motion' || kind === 'other') return true;
  // "Event 6": a code the add-on has no name for -- nothing for an owner to read.
  return /\blight (on|off|cycle)\b/i.test(label ?? '') || /^event \d+/i.test(label ?? '');
}
