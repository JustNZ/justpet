import * as Haptics from 'expo-haptics';
import { toast } from 'panelui-native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Action } from '../devices/summary';
import { useHA } from '../ha/store';

/** How long a button wears its "started" check before it is a button again. */
const DONE_MS = 1800;

/**
 * Runs a summary action as an HA service call, with haptics.
 *
 * Success shows on the button that started it (`done`, see `ActionButton`);
 * pass `toastOnSuccess` where no such button is left to show it -- an action
 * confirmed in an alert, say. A failure is always a toast: it needs words.
 */
export function useAction({ toastOnSuccess = false }: { toastOnSuccess?: boolean } = {}) {
  const { t } = useTranslation();
  const { callService } = useHA();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const run = async (action: Action) => {
    setBusy(action.key);
    setDone(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    try {
      await callService(action.domain, action.service, action.entityId, action.data);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setDone(action.key);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(null), DONE_MS);
      if (toastOnSuccess) toast.show({ variant: 'success', label: t('actions.done', { name: action.label }) });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      toast.show({
        variant: 'destructive',
        label: t('common.failed'),
        description: String((e as Error).message ?? e),
      });
    } finally {
      setBusy(null);
    }
  };

  return { busy, done, run };
}
