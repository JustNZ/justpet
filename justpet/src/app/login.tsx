import { LucidePawPrint } from 'lucide-react-native';
import { Alert, Button, Input, Text } from 'panelui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCSSVariable } from 'uniwind';
import { useHA } from '../ha/store';

export default function Login() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const primaryFg = useCSSVariable('--color-primary-foreground') as string | undefined;
  const { loginOAuth, loginToken } = useHA();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [useToken, setUseToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (useToken) await loginToken(url, token);
      else await loginOAuth(url);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerClassName="flex-grow justify-center gap-8 px-6"
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="items-center gap-3">
          <View className="h-20 w-20 items-center justify-center rounded-3xl bg-primary">
            <LucidePawPrint size={40} color={primaryFg} />
          </View>
          <Text size="3xl" weight="bold">
            JustPet
          </Text>
          <Text muted className="text-center">
            {t('auth.tagline')}
          </Text>
        </View>

        <View className="gap-4">
          <Input
            label={t('auth.serverLabel')}
            placeholder={t('auth.serverPlaceholder')}
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            textContentType="URL"
            description={t('auth.serverHint')}
          />
          {useToken ? (
            <Input
              label={t('auth.tokenLabel')}
              placeholder="eyJhbGciOi…"
              value={token}
              onChangeText={setToken}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              description={t('auth.tokenHint')}
            />
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <Alert.Content>
                <Alert.Title>{t('auth.failedTitle')}</Alert.Title>
                <Alert.Description>{error}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}

          <Button loading={busy} disabled={!url.trim() || (useToken && !token.trim())} onPress={submit}>
            {useToken ? t('auth.signInToken') : t('auth.signIn')}
          </Button>
          <Pressable onPress={() => setUseToken((v) => !v)} className="items-center py-2">
            <Text size="sm" muted>
              {useToken ? t('auth.useOAuth') : t('auth.useToken')}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
