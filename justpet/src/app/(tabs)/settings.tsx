import Constants from 'expo-constants';
import { Button, Card, Item, Switch, Text, useThemeMode } from 'panelui-native';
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

export default function Settings() {
  const { t } = useTranslation();
  const { session, status, devices, logout } = useHA();
  const { mode, toggleMode } = useThemeMode();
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
                onValueChange={toggleMode}
                accessibilityLabel={t('settings.darkMode')}
              />
            }
          />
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
