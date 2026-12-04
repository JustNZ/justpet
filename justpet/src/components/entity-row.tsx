/**
 * One entity as a row: its name, and either its value or the control HA
 * would offer for it on a dashboard. Every write is an ordinary HA service
 * call, so it goes through the add-on's MQTT command path exactly like a
 * dashboard tap does, and HA's permissions apply.
 */
import { LucideMinus, LucidePlus } from 'lucide-react-native';
import { Button, Item, Select, Switch, Text, toast } from 'panelui-native';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { PkEntity } from '../ha/petkit';
import { useHA } from '../ha/store';
import { formatState } from '../lib/format';

function useRun() {
  const { t } = useTranslation();
  const { callService } = useHA();
  const [busy, setBusy] = useState(false);
  const run = async (
    domain: string,
    service: string,
    entityId: string,
    data?: Record<string, unknown>,
    done?: string,
  ) => {
    setBusy(true);
    try {
      await callService(domain, service, entityId, data);
      if (done) toast.show({ variant: 'success', label: done });
    } catch (e) {
      toast.show({
        variant: 'destructive',
        label: t('common.failed'),
        description: String((e as Error).message ?? e),
      });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function EntityRow({ entity }: { entity: PkEntity }) {
  const { t } = useTranslation();
  const { states } = useHA();
  const s = states[entity.entityId];
  const unavailable = !s || s.state === 'unavailable';
  const name = entity.name;
  const { busy, run } = useRun();

  let action: ReactNode = (
    <Text muted size="sm" className="text-right" numberOfLines={2}>
      {formatState(s)}
    </Text>
  );

  if (entity.domain === 'button') {
    action = (
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        disabled={unavailable}
        onPress={() => run('button', 'press', entity.entityId, undefined, t('common.triggered', { name }))}
      >
        {t('common.run')}
      </Button>
    );
  } else if (entity.domain === 'switch' && s) {
    action = (
      <Switch
        value={s.state === 'on'}
        disabled={unavailable || busy}
        accessibilityLabel={name}
        onValueChange={(on) => run('switch', on ? 'turn_on' : 'turn_off', entity.entityId)}
      />
    );
  } else if (entity.domain === 'select' && s && Array.isArray(s.attributes.options)) {
    action = (
      <Select
        className="w-44"
        size="sm"
        value={s.state}
        disabled={unavailable || busy}
        title={name}
        accessibilityLabel={name}
        onValueChange={(option) => run('select', 'select_option', entity.entityId, { option })}
      >
        {(s.attributes.options as string[]).map((o) => (
          <Select.Item key={o} value={o} label={o} />
        ))}
      </Select>
    );
  } else if (entity.domain === 'number' && s) {
    const step = Number(s.attributes.step ?? 1);
    const min = Number(s.attributes.min ?? -Infinity);
    const max = Number(s.attributes.max ?? Infinity);
    const cur = Number(s.state);
    const set = (v: number) =>
      run('number', 'set_value', entity.entityId, { value: Math.min(max, Math.max(min, v)) });
    action = (
      <View className="flex-row items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={unavailable || busy || !(cur - step >= min)}
          onPress={() => set(cur - step)}
          accessibilityLabel={t('common.decrease', { name })}
        >
          <LucideMinus size={14} />
        </Button>
        <Text size="sm" className="min-w-12 text-center">
          {formatState(s)}
        </Text>
        <Button
          size="sm"
          variant="outline"
          disabled={unavailable || busy || !(cur + step <= max)}
          onPress={() => set(cur + step)}
          accessibilityLabel={t('common.increase', { name })}
        >
          <LucidePlus size={14} />
        </Button>
      </View>
    );
  }

  return (
    <Item size="sm">
      <Item.Content>
        <Item.Title numberOfLines={2}>{name}</Item.Title>
      </Item.Content>
      <Item.Actions>{action}</Item.Actions>
    </Item>
  );
}
