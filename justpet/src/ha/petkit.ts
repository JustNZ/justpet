/**
 * Which of Home Assistant's devices are petkit-local's, and what they are.
 *
 * The add-on announces everything over MQTT discovery (`ha/discovery.py`):
 * every device carries manufacturer `PetKit`, model = the device type in
 * upper case, and the identifier `petkit_{device_id}` -- or `petkit_pet_{id}`
 * for the virtual device each pet gets (`ha/publisher.py::_pet_identifiers`).
 * Every entity's `unique_id` is that identifier + `_` + the entity's key
 * (`EntityDef.unique_id_suffix`), so the key is recoverable from the registry
 * even when the user renamed the entity id. Keys are stable by design: the
 * add-on treats them as user state.
 */
import { domainOf } from './entities';

export interface DeviceRegistryEntry {
  id: string;
  identifiers: [string, string][];
  manufacturer: string | null;
  model: string | null;
  name: string | null;
  name_by_user: string | null;
  area_id: string | null;
  disabled_by: string | null;
}

export interface EntityRegistryEntry {
  entity_id: string;
  device_id: string | null;
  unique_id: string;
  platform: string;
  disabled_by: string | null;
  hidden_by: string | null;
  entity_category: 'config' | 'diagnostic' | null;
  name: string | null;
  original_name: string | null;
}

export type DeviceKind = 'pet' | 'litter' | 'feeder' | 'fountain' | 'purifier' | 'other';

export interface PkEntity {
  entityId: string;
  /** The add-on's entity key, e.g. `last_visit`, `weight_7d`. */
  key: string;
  domain: string;
  category: 'config' | 'diagnostic' | null;
  /** Registry name, falling back to the discovery name. */
  name: string;
}

export interface PkDevice {
  /** HA device registry id. */
  id: string;
  /** `petkit_12` / `petkit_pet_3`. */
  ident: string;
  kind: DeviceKind;
  model: string;
  name: string;
  entities: PkEntity[];
  /** key -> entity id, for screens that want one particular value. */
  byKey: Record<string, string>;
}

function kindOf(ident: string, model: string): DeviceKind {
  if (ident.startsWith('petkit_pet_') || model === 'PET') return 'pet';
  const m = model.toUpperCase();
  if (m.startsWith('T')) return 'litter';
  if (m.startsWith('D')) return 'feeder';
  if (m.startsWith('W') || m.startsWith('CTW')) return 'fountain';
  if (m.startsWith('K')) return 'purifier';
  return 'other';
}

function petkitIdent(d: DeviceRegistryEntry): string | null {
  for (const [, id] of d.identifiers ?? []) {
    if (typeof id === 'string' && id.startsWith('petkit_')) return id;
  }
  return null;
}

export function buildDevices(
  devices: DeviceRegistryEntry[],
  entities: EntityRegistryEntry[],
): PkDevice[] {
  const byDevice = new Map<string, EntityRegistryEntry[]>();
  for (const e of entities) {
    if (!e.device_id || e.disabled_by) continue;
    const list = byDevice.get(e.device_id) ?? [];
    list.push(e);
    byDevice.set(e.device_id, list);
  }

  const out: PkDevice[] = [];
  for (const d of devices) {
    if (d.disabled_by) continue;
    const ident = petkitIdent(d);
    if (!ident || d.manufacturer !== 'PetKit') continue;
    const model = d.model ?? '';
    const ents: PkEntity[] = (byDevice.get(d.id) ?? [])
      .filter((e) => !e.hidden_by)
      .map((e) => ({
        entityId: e.entity_id,
        key: e.unique_id.startsWith(`${ident}_`) ? e.unique_id.slice(ident.length + 1) : e.unique_id,
        domain: domainOf(e.entity_id),
        category: e.entity_category,
        name: e.name ?? e.original_name ?? e.entity_id,
      }));
    out.push({
      id: d.id,
      ident,
      kind: kindOf(ident, model),
      model,
      name: d.name_by_user ?? d.name ?? ident,
      entities: ents,
      byKey: Object.fromEntries(ents.map((e) => [e.key, e.entityId])),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
