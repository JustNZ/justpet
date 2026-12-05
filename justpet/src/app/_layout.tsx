// First, and it has to be first: this is what loads the Tailwind pipeline and
// the theme tokens every class name below resolves through.
import '../../global.css';
import '../lib/i18n';

import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useCSSVariable } from 'uniwind';
import { PanelUIProvider, Spinner, useThemeMode } from 'panelui-native';
import { View } from 'react-native';
import { AddonProvider } from '../addon/store';
import { HAProvider, useHA } from '../ha/store';
import { NotificationTaps, PushProvider } from '../notifications/push';
import { restoreTheme } from '../lib/theme-pref';
import { WidgetSync } from '../widgets/sync';

/**
 * React Navigation paints its own theme background over every screen and
 * defaults to an opaque light grey, which sits on top of the themed background
 * underneath — so without this the page never follows the theme.
 *
 * Building the navigation theme from the live tokens fixes it for every theme
 * at once: `useCSSVariable` subscribes to theme changes, so this re-runs on
 * each switch, including the named themes that the OS knows nothing about.
 */
function ThemedNavigation() {
  const { mode } = useThemeMode();
  const [background, card, text, border, primary] = useCSSVariable([
    '--color-background',
    '--color-card',
    '--color-foreground',
    '--color-border',
    '--color-primary',
  ]) as (string | undefined)[];

  /*
   * The window itself, which is behind everything React draws and is not
   * something a class name can reach. It matters because this theme is
   * PanelUI's rather than the device's: someone can be in a dark PanelUI theme
   * on a phone set to light, and then every strip the app is not painting —
   * behind the status bar, under the navigation bar, the gap a screen
   * transition opens — stays the light window colour. Telling the window the
   * token is what closes that gap.
   */
  useEffect(() => {
    if (background) void SystemUI.setBackgroundColorAsync(background);
  }, [background]);

  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    dark: mode === 'dark',
    colors: {
      ...base.colors,
      ...(background ? { background } : null),
      ...(card ? { card } : null),
      ...(text ? { text } : null),
      ...(border ? { border } : null),
      ...(primary ? { primary, notification: primary } : null),
    },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      <AppStack />
      <NotificationTaps />
      <WidgetSync />
      {/* Not style="auto": that reads the OS appearance, which is left
          unspecified for the named themes. */}
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
    </ThemeProvider>
  );
}

/** Signed out, only `login` exists; signed in, everything but `login`. */
function AppStack() {
  const { session } = useHA();
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const ready = session !== undefined && (fontsLoaded || !!fontError);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Spinner />
      </View>
    );
  }
  const signedIn = session !== null;
  return (
    <Stack screenOptions={{ headerShown: false, headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="device/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="pet/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="event/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="plan/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen
          name="live/[id]"
          options={{ headerShown: true, title: '', presentation: 'fullScreenModal', headerTransparent: true, headerTintColor: '#FFFFFF' }}
        />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
}

// Before the first frame: the owner's colour theme and light/dark choice,
// and the splash held until Inter and the stored session are ready -- so the
// first screen is drawn once, in the right font, on the right page.
void restoreTheme();
SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      {/* The data providers sit OUTSIDE PanelUI's: its portal (sheets,
          dialogs, toasts) renders at the provider, so anything inside an
          overlay -- a pet's avatar in the filter sheet -- would otherwise be
          cut off from HA and the add-on. */}
      <HAProvider>
        <AddonProvider>
          <PushProvider>
            <PanelUIProvider>
              <ThemedNavigation />
            </PanelUIProvider>
          </PushProvider>
        </AddonProvider>
      </HAProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
