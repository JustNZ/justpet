import Constants from 'expo-constants';
import { Button, Card, Item, PANEL_THEMES, Switch, Text, useThemeMode } from 'panelui-native';
import { Pressable, View } from 'react-native';
import { saveTheme } from '../../lib/theme-pref';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen, Section } from '../../components/screen';
import { useHA } from '../../ha/store';

function Row({ title, value, description }: { title: string; value?: ReactNode; description?: string }) {
  return (
    <Item size="sm">
      <Item.Content>
        <Item.Title>{title}</Item.Title>
        {description ? <Item.Description>{description}</Item.Description> : null}
      </Item.Content>
      {value !== undefined ? <Item.Actions>{value}</Item.Actions> : null}
    </Item>
  );
}

/** The "panel" family wears JustPet's teal (global.css), not PanelUI's grey. */
const SWATCH: Record<string, string> = { panel: '#14A89A' };

export default function Settings() {
  const { t } = useTranslation();
  const { session, status, devices, logout } = useHA();
  const { mode, toggleMode, family, setFamily } = useThemeMode();
  const muted = (s: string) => (
    <Text muted size="sm">
      {s}
    </Text>
  );

  return (
    <Screen title={t('settings.title')}>
      <Section title={t('settings.homeAssistant')}>
        <Card>
          <Item.Group>
            <Row title={t('settings.server')} description={session?.baseUrl} />
            <Item.Separator />
            <Row title={t('settings.status')} value={muted(t(`connection.status.${status}`))} />
            <Item.Separator />
            <Row
              title={t('settings.login')}
              value={muted(session?.kind === 'token' ? t('settings.loginToken') : t('settings.loginOAuth'))}
            />
            <Item.Separator />
            <Row title={t('settings.devices')} value={muted(String(devices.length))} />
          </Item.Group>
        </Card>
      </Section>

      <Section title={t('settings.appearance')}>
        <Card>
          <Row
            title={t('settings.darkMode')}
            value={
              <Switch
                value={mode === 'dark'}
                onValueChange={(on) => {
                  toggleMode();
                  saveTheme(family.id, on ? 'dark' : 'light');
                }}
                accessibilityLabel={t('settings.darkMode')}
              />
            }
          />
          <Item.Separator />
          <View className="gap-3 px-4 py-3">
            <Text>{t('settings.colour')}</Text>
            <View className="flex-row gap-4">
              {PANEL_THEMES.map((f) => {
                const active = f.id === family.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => {
                      setFamily(f.id);
                      saveTheme(f.id, mode);
                    }}
                    className="items-center gap-1.5"
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <View
                      className={`h-11 w-11 rounded-full border-[3px] ${active ? 'border-foreground' : 'border-transparent'}`}
                      style={{ backgroundColor: SWATCH[f.id] ?? f.swatch[0] }}
                    />
                    <Text size="xs" muted={!active}>
                      {t(`settings.themes.${f.id}`, { defaultValue: f.name })}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Card>
      </Section>

      <Button variant="destructive" onPress={() => void logout()}>
        {t('settings.logout')}
      </Button>
      <Text size="xs" muted className="text-center">
        JustPet {Constants.expoConfig?.version}
      </Text>
    </Screen>
  );
}
