import { Box, Cat, Droplets, Toilet, UtensilsCrossed, Wind } from 'lucide-react-native';
import { useCSSVariable } from 'uniwind';
import type { DeviceKind } from '../ha/petkit';

const ICONS = {
  pet: Cat,
  litter: Toilet,
  feeder: UtensilsCrossed,
  fountain: Droplets,
  purifier: Wind,
  other: Box,
} as const;

export function DeviceIcon({ kind, size = 20, color }: { kind: DeviceKind; size?: number; color?: string }) {
  const fg = useCSSVariable('--color-foreground') as string | undefined;
  const Icon = ICONS[kind];
  return <Icon size={size} color={color ?? fg} />;
}
