import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Card, Item, Text } from 'panelui-native';
import { LucideChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { useCSSVariable } from 'uniwind';
import { useHA } from '../ha/store';
import type { PkDevice, PkEntity } from '../ha/petkit';
import { EntityRow } from './entity-row';
import { Section } from './screen';

const CONTROLS = new Set(['switch', 'select', 'number']);
const PICTURES = new Set(['camera', 'image']);

function group(entities: PkEntity[]) {
  const actions: PkEntity[] = [];
  const controls: PkEntity[] = [];
  const status: PkEntity[] = [];
  const config: PkEntity[] = [];
  const diagnostic: PkEntity[] = [];
  const pictures: PkEntity[] = [];
  for (const e of entities) {
    if (PICTURES.has(e.domain)) pictures.push(e);
    else if (e.category === 'diagnostic') diagnostic.push(e);
    else if (e.category === 'config') config.push(e);
    else if (e.domain === 'button') actions.push(e);
    else if (CONTROLS.has(e.domain)) controls.push(e);
    else status.push(e);
  }
  const byName = (a: PkEntity, b: PkEntity) => a.name.localeCompare(b.name);
  [actions, controls, status, config, diagnostic].forEach((l) => l.sort(byName));
  return { actions, controls, status, config, diagnostic, pictures };
}

function EntityCard({ entities }: { entities: PkEntity[] }) {
  return (
    <Card>
      <Item.Group>
        {entities.map((e, i) => (
          <View key={e.entityId}>
            {i > 0 ? <Item.Separator /> : null}
            <EntityRow entity={e} />
          </View>
        ))}
      </Item.Group>
    </Card>
  );
}

/** HA serves camera and image entities through its own proxy, with a token in `entity_picture`. */
function Picture({ entity }: { entity: PkEntity }) {
  const { states, absoluteUrl } = useHA();
  const s = states[entity.entityId];
  const pic = s?.attributes.entity_picture as string | undefined;
  if (!pic || s?.state === 'unavailable') return null;
  // `last_updated` busts the image cache when HA has a new picture.
  const uri = `${absoluteUrl(pic)}${pic.includes('?') ? '&' : '?'}t=${s.last_updated}`;
  return (
    <Card className="overflow-hidden">
      <Image source={{ uri }} style={{ width: '100%', aspectRatio: 16 / 9 }} resizeMode="cover" />
      <Text size="sm" muted className="px-4 py-2">
        {entity.name}
      </Text>
    </Card>
  );
}

function Collapsible({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const muted = useCSSVariable('--color-muted-foreground') as string | undefined;
  return (
    <View className="gap-2">
      <Pressable
        onPress={() => setOpen((o) => !o)}
        className="flex-row items-center gap-1 px-1"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text size="sm" weight="semibold" muted className="flex-1 uppercase tracking-wide">
          {title}
        </Text>
        <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
          <LucideChevronRight size={16} color={muted} />
        </View>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export function EntitySections({ device }: { device: PkDevice }) {
  const { t } = useTranslation();
  const g = group(device.entities);
  return (
    <>
      {g.pictures.map((e) => (
        <Picture key={e.entityId} entity={e} />
      ))}
      {g.actions.length ? (
        <Section title={t('device.actions')}>
          <EntityCard entities={g.actions} />
        </Section>
      ) : null}
      {g.status.length ? (
        <Section title={t('device.status')}>
          <EntityCard entities={g.status} />
        </Section>
      ) : null}
      {g.controls.length ? (
        <Section title={t('device.controls')}>
          <EntityCard entities={g.controls} />
        </Section>
      ) : null}
      {g.config.length ? (
        <Collapsible title={t('device.settings', { count: g.config.length })}>
          <EntityCard entities={g.config} />
        </Collapsible>
      ) : null}
      {g.diagnostic.length ? (
        <Collapsible title={t('device.diagnostics', { count: g.diagnostic.length })}>
          <EntityCard entities={g.diagnostic} />
        </Collapsible>
      ) : null}
    </>
  );
}
