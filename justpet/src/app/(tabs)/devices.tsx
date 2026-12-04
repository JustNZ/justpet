import { Card, Item } from 'panelui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DeviceRow } from '../../components/device-row';
import { Screen, Section } from '../../components/screen';
import type { DeviceKind } from '../../ha/petkit';
import { useHA } from '../../ha/store';

const ORDER: DeviceKind[] = ['litter', 'feeder', 'fountain', 'purifier', 'other', 'pet'];

export default function Devices() {
  const { t } = useTranslation();
  const { devices } = useHA();
  return (
    <Screen title={t('navigation.tabs.devices')}>
      {ORDER.map((kind) => {
        const list = devices.filter((d) => d.kind === kind);
        if (!list.length) return null;
        return (
          <Section key={kind} title={t(`kindsPlural.${kind}`)}>
            <Card>
              <Item.Group>
                {list.map((d, i) => (
                  <View key={d.id}>
                    {i > 0 ? <Item.Separator /> : null}
                    <DeviceRow device={d} />
                  </View>
                ))}
              </Item.Group>
            </Card>
          </Section>
        );
      })}
    </Screen>
  );
}
