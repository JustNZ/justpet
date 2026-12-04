import { HeaderHeightContext } from 'expo-router/react-navigation';
import { Alert, Button, cn, Text } from 'panelui-native';
import { useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHA } from '../ha/store';

/**
 * A scrolling page: optional large title, pull-to-refresh, and the connection
 * banner. Clears the navigation header on pages that have one (`withHeader`),
 * otherwise just the status bar.
 */
export function Screen({
  title,
  subtitle,
  children,
  className,
  onRefresh,
  header,
  withHeader = false,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  /** Pull-to-refresh; defaults to reloading HA's registries. */
  onRefresh?: () => Promise<unknown>;
  /** Rendered beside the title, e.g. a date switcher. */
  header?: ReactNode;
  /**
   * The screen shows a navigation header (device, pet, event pages). Only then
   * is the content pushed below it. `HeaderHeightContext` alone cannot decide
   * this: under NativeTabs it still reports the hidden root stack's header
   * height, which left ~66 pt of empty space above every tab's title.
   */
  withHeader?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const headerHeight = useContext(HeaderHeightContext) || 0;
  const { refresh } = useHA();
  const [refreshing, setRefreshing] = useState(false);

  // On iOS, NativeTabs (react-native-screens) sets the first ScrollView of
  // each tab to adjust its content insets automatically -- overriding
  // `contentInsetAdjustmentBehavior` below -- so the status bar and the
  // floating tab bar are already cleared there. Adding `insets.top` on top of
  // that counted the status bar twice: 62 pt of empty space above every title.
  const paddingTop = withHeader
    ? (Platform.OS === 'ios' ? (headerHeight > 0 ? headerHeight : insets.top + 44) : 0) + 10
    : Platform.OS === 'ios'
      ? 10
      : insets.top + 10;

  return (
    <ScrollView
      className={cn('flex-1 bg-background', className)}
      contentContainerClassName="gap-4 px-5"
      contentContainerStyle={{ paddingTop, paddingBottom: insets.bottom + 40 }}
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          progressViewOffset={paddingTop}
          onRefresh={async () => {
            setRefreshing(true);
            await (onRefresh ?? refresh)().catch(() => undefined);
            setRefreshing(false);
          }}
        />
      }
    >
      {title ? (
        <View className="flex-row items-end gap-3 pb-1">
          <View className="flex-1 gap-1">
            <Text size="3xl" weight="bold">
              {title}
            </Text>
            {subtitle ? <Text muted>{subtitle}</Text> : null}
          </View>
          {header}
        </View>
      ) : null}
      <ConnectionBanner />
      {children}
    </ScrollView>
  );
}

function ConnectionBanner() {
  const { t } = useTranslation();
  const { status, logout } = useHA();
  if (status === 'connected' || status === 'connecting') return null;
  if (status === 'auth_failed') {
    return (
      <Alert variant="destructive">
        <Alert.Content>
          <Alert.Title>{t('connection.expiredTitle')}</Alert.Title>
          <Alert.Description>{t('connection.expiredBody')}</Alert.Description>
        </Alert.Content>
        <Button size="sm" variant="outline" onPress={() => void logout()}>
          {t('connection.relogin')}
        </Button>
      </Alert>
    );
  }
  return (
    <Alert variant="warning">
      <Alert.Content>
        <Alert.Title>{t('connection.offlineTitle')}</Alert.Title>
        <Alert.Description>{t('connection.offlineBody')}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text size="sm" weight="medium" className="px-1 uppercase tracking-wide text-muted-foreground">
        {title}
      </Text>
      {children}
    </View>
  );
}
