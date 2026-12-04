/**
 * Names as an owner would say them on a card. Devices are usually named
 * "<kind> <where/whose>" ("Katzentoilette Flur Unten", "Futterautomat Akari");
 * on a card whose illustration already says what it is, the kind word is
 * noise that pushes the useful part off the edge. Detail pages keep the full
 * name.
 */
import type { PkDevice } from '../ha/petkit';

const KIND_WORDS = [
  'katzentoilette',
  'katzenklo',
  'katzenkiste',
  'toilette',
  'futterautomat',
  'futterspender',
  'trinkbrunnen',
  'wasserbrunnen',
  'brunnen',
  'luftreiniger',
  'litter box',
  'litterbox',
  'feeder',
  'fountain',
  'purifier',
];

export function shortName(device: Pick<PkDevice, 'name'>): string {
  const name = device.name.trim();
  const lower = name.toLowerCase();
  for (const word of KIND_WORDS) {
    if (lower.startsWith(`${word} `)) {
      const rest = name.slice(word.length).trim().replace(/^[-–·:]\s*/, '');
      if (rest) return rest;
    }
  }
  return name;
}

/**
 * One colour per cat, the same everywhere she appears -- avatar, charts,
 * timeline. Picked by id so it never changes when cats are renamed; the set
 * is chosen to stay distinct from each other and from the UI's status colours
 * in both light and dark mode.
 */
const PET_COLORS = ['#F59E0B', '#8B5CF6', '#EC4899', '#0EA5E9', '#22C55E', '#F97316', '#6366F1', '#14B8A6'];

export function petColor(petId: number | null | undefined): string {
  if (petId == null) return '#94A3B8';
  return PET_COLORS[Math.abs(petId) % PET_COLORS.length];
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 1)).toUpperCase();
}
