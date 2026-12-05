/**
 * Product colours for the device illustrations.
 *
 * The one place the app names colours itself: these are the devices' own
 * materials (white plastic, smoked lids, steel, water, kibble), not UI
 * colours, so they do not come from the PanelUI theme. The dark variant
 * dims the white so the devices do not glare on a graphite background.
 */
import { useThemeMode } from 'panelui-native';
import { useEffect } from 'react';
import {
  cancelAnimation,
  Easing,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

export interface ArtPalette {
  body: string;
  bodyShade: string;
  stroke: string;
  inner: string;
  dark: string;
  glass: string;
  glassEdge: string;
  steel: string;
  steelShade: string;
  water: string;
  waterDeep: string;
  waterFoam: string;
  kibble: string;
  kibbleDark: string;
  litter: string;
  litterDark: string;
  led: string;
  ledWarn: string;
  ledError: string;
  shadow: string;
  cat: string;
}

const LIGHT: ArtPalette = {
  body: '#F8FAFB',
  bodyShade: '#E7ECF0',
  stroke: '#D3DCE2',
  inner: '#EEF2F5',
  dark: '#2A3036',
  glass: 'rgba(96,112,124,0.22)',
  glassEdge: 'rgba(96,112,124,0.38)',
  steel: '#D6DDE2',
  steelShade: '#B8C3CB',
  water: '#8CCFEA',
  waterDeep: '#52A9D8',
  waterFoam: '#E6F6FC',
  kibble: '#C99258',
  kibbleDark: '#9E6C3A',
  // Grey clay litter, as in the owner's T5 -- not the beige of a product shot.
  litter: '#97948F',
  litterDark: '#6E6B66',
  led: '#4FD1A1',
  ledWarn: '#F5A524',
  ledError: '#F31260',
  shadow: 'rgba(30,45,60,0.10)',
  cat: '#4A4E55',
};

const DARK: ArtPalette = {
  ...LIGHT,
  body: '#DDE3E7',
  bodyShade: '#C3CCD3',
  stroke: '#9DAAB4',
  inner: '#CDD5DB',
  dark: '#15191D',
  glass: 'rgba(20,28,34,0.35)',
  glassEdge: 'rgba(20,28,34,0.5)',
  steel: '#B7C1C8',
  steelShade: '#8F9BA4',
  water: '#5FB4DC',
  waterDeep: '#2F86BC',
  waterFoam: '#CDEBF7',
  litter: '#8A8782',
  litterDark: '#65625D',
  shadow: 'rgba(0,0,0,0.35)',
  cat: '#2B2E33',
};

export function useArtPalette(): ArtPalette {
  const { mode } = useThemeMode();
  return mode === 'dark' ? DARK : LIGHT;
}

/** Animations stop when the user asked iOS to reduce motion. */
export function useAnimate(active: boolean): boolean {
  const reduced = useReducedMotion();
  return active && !reduced;
}

/** A 0 -> 1 linear loop while `active`; parked at 0 otherwise. */
export function useLoop(active: boolean, duration: number) {
  const v = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      cancelAnimation(v);
      v.value = 0;
      return;
    }
    v.value = 0;
    v.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(v);
  }, [active, duration, v]);
  return v;
}
