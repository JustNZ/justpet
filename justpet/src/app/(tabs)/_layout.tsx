import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { NativeTabs } from 'expo-router/native-tabs';
import { LucideHistory, LucideLayoutGrid, LucidePawPrint, LucideSettings } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { useCSSVariable } from 'uniwind';

export default function TabsLayout() {
  const { t } = useTranslation();
  const isIos = Platform.OS === 'ios';
  const [active, activeFg, inactive, background] = useCSSVariable([
    '--color-primary',
    '--color-primary-foreground',
    '--color-muted-foreground',
    '--color-background',
  ]) as string[];

  return (
    <NativeTabs
      {...(!isIos && {
        backgroundColor: background,
        iconColor: { default: inactive, selected: activeFg },
        labelStyle: { default: { color: inactive }, selected: { color: active } },
        labelVisibilityMode: 'labeled' as const,
      })}
    >
      <NativeTabs.Trigger name="index">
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

      <NativeTabs.Trigger name="timeline">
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

      <NativeTabs.Trigger name="devices">
        <NativeTabs.Trigger.Label>{t('navigation.tabs.devices')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={isIos ? 'square.grid.2x2' : undefined}
          src={
            isIos ? (
              <LucideLayoutGrid color={inactive} size={24} />
            ) : (
              <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="view-grid-outline" />
            )
          }
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="settings">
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
