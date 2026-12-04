import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { NativeTabs } from 'expo-router/native-tabs';
import { LucideHistory, LucidePawPrint, LucideSettings, LucideSlidersHorizontal, LucideSparkles } from 'lucide-react-native';
import { useCareCount } from '../../devices/maintenance';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { useCSSVariable } from 'uniwind';

export default function TabsLayout() {
  const { t } = useTranslation();
  const care = useCareCount();
  const isIos = Platform.OS === 'ios';
  const [active, activeFg, inactive, background] = useCSSVariable([
    '--color-primary',
    '--color-primary-foreground',
    '--color-muted-foreground',
    '--color-background',
  ]) as string[];

  // Every tab sets `disableAutomaticContentInsets`: left to itself, iOS
  // re-applies the automatic insets when a tab is shown again and leaves the
  // page scrolled with its title under the status bar, out of reach. The
  // pages clear the bars themselves (components/screen.tsx).
  return (
    <NativeTabs
      tintColor={active}
      {...(isIos && {
        // The selected tab in the accent, like the rest of the app; iOS 26
        // tab bars ignore `tintColor` alone for icon and label.
        iconColor: { selected: active },
        labelStyle: { selected: { color: active } },
      })}
      {...(!isIos && {
        backgroundColor: background,
        iconColor: { default: inactive, selected: activeFg },
        labelStyle: { default: { color: inactive }, selected: { color: active } },
        labelVisibilityMode: 'labeled' as const,
      })}
    >
      <NativeTabs.Trigger name="index" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>{t('navigation.tabs.home')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={isIos ? 'pawprint' : undefined}
          src={
            isIos ? (
              <LucidePawPrint color={inactive} size={24} />
            ) : (
              <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="paw" />
            )
          }
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="timeline" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>{t('navigation.tabs.timeline')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={isIos ? 'clock.arrow.circlepath' : undefined}
          src={
            isIos ? (
              <LucideHistory color={inactive} size={24} />
            ) : (
              <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="history" />
            )
          }
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger
        name="care"
        disableAutomaticContentInsets
        // An empty string (not undefined) clears a badge already set on the
        // native tab item -- same note as in JustUs.
        unstable_nativeProps={{ badgeValue: care.due ? String(care.due) : '' }}
      >
        <NativeTabs.Trigger.Label>{t('navigation.tabs.care')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={isIos ? { default: 'bubbles.and.sparkles', selected: 'bubbles.and.sparkles.fill' } : undefined}
          src={
            isIos ? (
              <LucideSparkles color={inactive} size={24} />
            ) : (
              <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="shimmer" />
            )
          }
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="devices" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>{t('navigation.tabs.devices')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={isIos ? 'slider.horizontal.3' : undefined}
          src={
            isIos ? (
              <LucideSlidersHorizontal color={inactive} size={24} />
            ) : (
              <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="tune-variant" />
            )
          }
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="settings" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>{t('navigation.tabs.settings')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={isIos ? 'gearshape' : undefined}
          src={
            isIos ? (
              <LucideSettings color={inactive} size={24} />
            ) : (
              <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="cog-outline" />
            )
          }
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
