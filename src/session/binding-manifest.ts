import type { State } from '../blueprint.ts';
import defaults from './binding-defaults.json' with { type: 'json' };

export type PointMode = 'TAKE' | 'DEPOSIT';
export interface ArmPoint {
  type: string;
  first: PointMode;
  alternate: PointMode;
}
export const defaultLimits = defaults.limits;
export type BindingLimits = typeof defaultLimits;
export type StateValue = number | Record<string, number>;
const actions = ['display', 'arm', 'frog', 'postbox', 'track', 'storage'] as const;
export type DeviceKind = (typeof actions)[number];
export interface Device {
  tool: DeviceKind;
  entity: string;
  panel?: boolean;
}
export interface BindingTable {
  devices: Record<string, Device>;
  display: string[];
  chain: Record<string, string>;
  station: string[];
  storage: string[];
  tunnels: string[];
  tracks: Record<string, StateValue>;
  trackAxes: [number, number][];
  pointTypes: ArmPoint[];
  /** 0 = not a target, 1…n index pointTypes, keyed only by distinguishing state properties. */
  arm: Record<string, StateValue>;
  limits: Partial<BindingLimits>;
}
export const builtInBindings = defaults as unknown as BindingTable;
// Snapshot from the two built-in sets. JARs expose assets but cannot run a mod's
// registration callbacks. Project the measured rules onto the blocks actually
// loaded, once per resource change. An export always replaces this entire set.
export function bindingTable(
  catalog?: { bindings: BindingTable | null },
  present: (id: string) => boolean = () => true
): BindingTable | null {
  if (catalog !== undefined) return catalog.bindings;
  const subset = <T>(records: Record<string, T>) =>
    Object.fromEntries(Object.entries(records).filter(([id]) => present(id)));
  const devices = subset(builtInBindings.devices),
    chain = subset(builtInBindings.chain);
  if (!Object.keys(devices).length && !Object.keys(chain).length) return null;
  return {
    ...builtInBindings,
    devices,
    chain,
    display: builtInBindings.display.filter(present),
    tunnels: builtInBindings.tunnels.filter(present),
    storage: builtInBindings.storage.filter(present),
    station: builtInBindings.station.filter(present),
    tracks: subset(builtInBindings.tracks),
    arm: subset(builtInBindings.arm),
  };
}
function object(s: unknown): s is Record<string, unknown> {
  return !!s && typeof s === 'object' && !Array.isArray(s);
}
function properties(key: string) {
  return key.split(',').map((f) => f.slice(0, f.indexOf('=')));
}

function validIndexTable(obj: unknown, defaults: ReadonlyMap<string, unknown>, length: number) {
  const index = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= length;
  return (
    object(obj) &&
    Object.entries(obj).every(([id, entry]) => {
      if (!defaults.has(id)) return false;
      if (index(entry)) return true;
      if (!object(entry) || !Object.keys(entry).length) return false;
      const keys = Object.keys(entry),
        schema = properties(keys[0]);
      return (
        new Set(schema).size === schema.length &&
        keys.every(
          (k) =>
            /^[a-z0-9_]+=[^,=]+(,[a-z0-9_]+=[^,=]+)*$/.test(k) &&
            properties(k).join() === schema.join() &&
            index(entry[k])
        )
      );
    })
  );
}
export function validBindings(
  data: unknown,
  defaults: ReadonlyMap<string, unknown>
): data is BindingTable | null {
  if (data === null) return true;
  const modes = new Set(['TAKE', 'DEPOSIT']);
  const validId = (v: unknown) => typeof v === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
  return (
    object(data) &&
    [data.display, data.station, data.storage, data.tunnels].every(
      (list) =>
        Array.isArray(list) &&
        list.every((id) => typeof id === 'string' && defaults.has(id)) &&
        new Set(list).size === list.length
    ) &&
    object(data.chain) &&
    Object.entries(data.chain).every(([id, be]) => defaults.has(id) && validId(be)) &&
    object(data.devices) &&
    Object.entries(data.devices).every(
      ([id, d]) =>
        defaults.has(id) &&
        object(d) &&
        validId(d.entity) &&
        actions.some((k) => k === d.tool) &&
        (d.panel === undefined || typeof d.panel === 'boolean')
    ) &&
    Array.isArray(data.pointTypes) &&
    data.pointTypes.every(
      (item) =>
        object(item) &&
        validId(item.type) &&
        typeof item.first === 'string' &&
        modes.has(item.first) &&
        typeof item.alternate === 'string' &&
        modes.has(item.alternate)
    ) &&
    Array.isArray(data.trackAxes) &&
    data.trackAxes.every(
      (a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) && a.some(Boolean)
    ) &&
    object(data.limits) &&
    Object.entries(data.limits).every(
      ([k, v]) => Object.hasOwn(defaultLimits, k) && typeof v === 'number' && Number.isSafeInteger(v) && v > 0
    ) &&
    validIndexTable(data.arm, defaults, data.pointTypes.length) &&
    validIndexTable(data.tracks, defaults, data.trackAxes.length)
  );
}

export function stateValue(
  entry: StateValue | undefined,
  state: State,
  defaults?: Record<string, string>
): number | undefined {
  if (entry === undefined || typeof entry === 'number') return entry;
  const fields = properties(Object.keys(entry)[0] ?? '');
  return entry[fields.map((k) => k + '=' + (state.properties[k] ?? defaults?.[k])).join(',')];
}
