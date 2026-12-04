/**
 * The colour theme and light/dark choice, remembered across launches.
 *
 * PanelUI's families (`PANEL_THEMES`): "panel" carries JustPet's own teal
 * (global.css), "moon" is indigo, "grass" green. Kept in SecureStore only
 * because it is already a dependency; a lost value just means the default.
 */
import * as SecureStore from 'expo-secure-store';
import { PANEL_THEMES, PanelUITheme, type ThemeMode } from 'panelui-native';

const KEY = 'justpet.theme.v1';

export async function restoreTheme(): Promise<void> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return;
    const { family, mode } = JSON.parse(raw) as { family: string; mode: ThemeMode };
    const f = PANEL_THEMES.find((x) => x.id === family);
    if (f) PanelUITheme.setTheme(f[mode === 'dark' ? 'dark' : 'light']);
  } catch {
    // Nothing stored or unreadable: keep the default.
  }
}

export function saveTheme(family: string, mode: ThemeMode): void {
  void SecureStore.setItemAsync(KEY, JSON.stringify({ family, mode })).catch(() => undefined);
}
