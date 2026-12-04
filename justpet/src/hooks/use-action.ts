import * as Haptics from 'expo-haptics';
import { toast } from 'panelui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Action } from '../devices/summary';
import { useHA } from '../ha/store';

/** Runs a summary action as an HA service call, with haptics and a toast. */
export function useAction() {
  const { t } = useTranslation();
  const { callService } = useHA();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (action: Action) => {
    setBusy(action.key);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    try {
      await callService(action.domain, action.service, action.entityId, action.data);
      toast.show({ variant: 'success', label: t('actions.done', { name: action.label }) });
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

  return { busy, run };
}
