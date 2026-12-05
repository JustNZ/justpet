/**
 * Care: every filter, desiccant pack, deodorizer and condition in one place,
 * the urgent ones first. Replacing a part is one tap (with a confirmation,
 * since it resets the device's counter).
 */
import {
  LucideBatteryMedium,
  LucideBrushCleaning,
  LucideCircleCheck,
  LucideDroplet,
  LucideFilter,
  LucideLayers,
  LucidePackage,
  LucideSprayCan,
  LucideTrash2,
  LucideUtensilsCrossed,
  LucideWind,
  type LucideIcon,
} from 'lucide-react-native';
import { Button, Card, Text } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { Alert as RNAlert, View } from 'react-native';
import { useCSSVariable } from 'uniwind';
import { DeviceArt } from '../../components/art/device-art';
import { Screen, Section } from '../../components/screen';
import { useCare, type CareItem, type CareKind, type Urgency } from '../../devices/maintenance';
import { useAction } from '../../hooks/use-action';

const ICONS: Record<CareKind, LucideIcon> = {
  filter: LucideFilter,
  water: LucideDroplet,
  battery: LucideBatteryMedium,
  clean: LucideBrushCleaning,
  desiccant: LucidePackage,
  food: LucideUtensilsCrossed,
  n50: LucideWind,
  n60: LucideSprayCan,
  waste: LucideTrash2,
  litter: LucideLayers,
};

const TONE: Record<Urgency, string> = {
  due: '--color-destructive',
  soon: '--color-warning',
  ok: '--color-success',
};

function Bar({ pct, urgency }: { pct: number; urgency: Urgency }) {
  const [color, track] = useCSSVariable([TONE[urgency], '--color-muted']) as string[];
  return (
    <View className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: track }}>
      <View
        className="h-full rounded-full"
        style={{ width: `${Math.max(3, Math.min(100, pct))}%`, backgroundColor: color }}
      />
    </View>
  );
}

function CareRow({ item, showDevice }: { item: CareItem; showDevice: boolean }) {
  const { t } = useTranslation();
  const { busy, run } = useAction({ toastOnSuccess: true });
  const color = useCSSVariable(TONE[item.urgency]) as string | undefined;
  const Icon = ICONS[item.kind];
  const reset = item.reset;

  const confirm = () => {
    if (!reset) return;
    RNAlert.alert(
      t('care.confirmTitle', { what: item.label }),
      t('care.confirmBody', { device: item.device.name }),
      [
        { text: t('pet.avatar.cancel'), style: 'cancel' },
        { text: reset.label, onPress: () => void run(reset) },
      ],
    );
  };

  return (
    <View className="gap-2 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <View
          className="h-9 w-9 items-center justify-center rounded-full"
          style={{ backgroundColor: color ? `${color}22` : undefined }}
        >
          <Icon size={18} color={color} />
        </View>
        <View className="flex-1">
          <Text weight="semibold">{item.label}</Text>
          {showDevice ? (
            <Text size="xs" muted numberOfLines={1}>
              {item.device.name}
            </Text>
          ) : null}
        </View>
        {/* No style at all when ok: even `color: undefined` overrides the
            theme's text colour and rendered black on dark. */}
        <Text weight="semibold" {...(item.urgency === 'ok' ? {} : { style: { color } })}>
          {item.value}
        </Text>
      </View>
      {item.pct !== null ? <Bar pct={item.pct} urgency={item.urgency} /> : null}
      {item.urgency !== 'ok' && item.hint ? (
        <Text size="sm" muted>
          {item.hint}
        </Text>
      ) : null}
      {reset && (item.urgency !== 'ok' || showDevice === false) ? (
        <Button
          size="sm"
          variant={item.urgency === 'ok' ? 'outline' : 'primary'}
          className="self-start rounded-full"
          loading={busy === reset.key}
          onPress={confirm}
        >
          {reset.label}
        </Button>
      ) : null}
    </View>
  );
}

function Rows({ items, showDevice }: { items: CareItem[]; showDevice: boolean }) {
  return (
    <Card>
      {items.map((it, i) => (
        <View key={it.id} className={i > 0 ? 'border-t border-border' : ''}>
          <CareRow item={it} showDevice={showDevice} />
        </View>
      ))}
    </Card>
  );
}

export default function Care() {
  const { t } = useTranslation();
  const items = useCare();
  const urgent = items.filter((i) => i.urgency !== 'ok');
  const success = useCSSVariable('--color-success') as string | undefined;

  // One card per device, in the order the devices first appear (urgent first).
  const byDevice = new Map<string, CareItem[]>();
  for (const it of items) {
    const list = byDevice.get(it.device.id) ?? [];
    list.push(it);
    byDevice.set(it.device.id, list);
  }

  return (
    <Screen
      title={t('care.title')}
      subtitle={urgent.length ? t('care.attention', { n: urgent.length }) : t('care.allGood')}
    >
      {urgent.length ? (
        <Section title={t('care.now')}>
          <Rows items={urgent} showDevice />
        </Section>
      ) : (
        <Card className="flex-row items-center gap-3 p-4">
          <LucideCircleCheck size={28} color={success} />
          <Text className="flex-1">{t('care.allGoodBody')}</Text>
        </Card>
      )}

      <Section title={t('care.devices')}>
        <View className="gap-3">
          {[...byDevice.values()].map((list) => (
            <Card key={list[0].device.id} className="overflow-hidden">
              <View className="flex-row items-center gap-3 border-b border-border px-3 py-2">
                <DeviceArt device={list[0].device} size={48} />
                <View className="flex-1">
                  <Text weight="semibold" numberOfLines={1}>
                    {list[0].device.name}
                  </Text>
                  <Text size="xs" muted>
                    {t(`kinds.${list[0].device.kind}`)} · {list[0].device.model}
                  </Text>
                </View>
              </View>
              {list.map((it, i) => (
                <View key={it.id} className={i > 0 ? 'border-t border-border' : ''}>
                  <CareRow item={it} showDevice={false} />
                </View>
              ))}
            </Card>
          ))}
        </View>
      </Section>
    </Screen>
  );
}
