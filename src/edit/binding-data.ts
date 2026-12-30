import { frogReach, frogYaw } from '../frogport.ts';
import type { BindingTable, Device } from '../session/binding-manifest.ts';
import type { Tag } from '../nbt.ts';
import type { Vec } from './region.ts';
import type { Cell } from './history.ts';
import { bindingLimits, offsetFrom, pointCenter, type BindingPoint } from './binding-targets.ts';
import { byte, compound, int, position } from './tags.ts';

export const stringTag = (value: string): Tag => ({ type: 8, value });
const float = (value: number): Tag => ({ type: 5, value });
const objectTag = (value: Record<string, Tag>): Tag => ({ type: 10, value });
export function relative(pos: Vec, legacy: boolean): Tag {
  return legacy ? objectTag({ X: int(pos[0]), Y: int(pos[1]), Z: int(pos[2]) }) : position(pos);
}

export function placementProblem(points: BindingPoint[], pos: Vec, table: BindingTable) {
  const limits = bindingLimits(table);
  for (const p of points) {
    const d = Math.hypot(...offsetFrom(p.pos, pos));
    if (!d) return '放置位置和选点重合，请换一个位置。';
    if (p.kind === 'display' && d >= limits.displayLinkRange)
      return '离显示目标太远，距离需小于 ' + limits.displayLinkRange + ' 格。';
    if (p.kind === 'track' && d >= 16) return '离选中的轨道太远，距离需小于 16 格。';
    if (p.kind === 'arm' && d >= limits.mechanicalArmRange)
      return '动力臂够不到 ' + p.pos.join(' / ') + '，距离需小于 ' + limits.mechanicalArmRange + ' 格。';
    if (p.kind === 'frog' || p.kind === 'postbox') {
      const point = pointCenter(p);
      const reach = frogReach(pos, point, limits.packagePortRange);
      if (p.kind === 'frog' && reach.status === 'below') return '蛙港够不到下方的锁链，请把蛙港放低一些。';
      if (reach.distance > limits.packagePortRange)
        return '目标超出 ' + limits.packagePortRange + ' 格，请靠近后放置。';
    }
  }
}

function portData(p: BindingPoint, rel: Tag, legacy: boolean) {
  const frog = p.kind === 'frog';
  const values: Record<string, Tag> = legacy
    ? { Type: stringTag(frog ? 'ChainConveyor' : 'TrainStation'), RelativePos: rel }
    : { type: stringTag(frog ? 'create:chain_conveyor' : 'create:train_station'), relative_pos: rel };
  if (frog) {
    const { progress, connection, flipped } = p.anchor;
    values[legacy ? 'ChainPos' : 'chain_pos'] = float(progress);
    if (connection) values[legacy ? 'Connection' : 'connection'] = relative(connection, legacy);
    if (!legacy || connection) values[legacy ? 'Flipped' : 'flipped'] = byte(flipped);
  }
  return { Target: objectTag(values), AcceptsPackages: byte(true), AddressFilter: stringTag('') };
}
function frequencyTag(id?: string): Tag {
  if (id)
    return {
      type: 11,
      value: Int32Array.from(id.replaceAll('-', '').match(/.{8}/g)!, (word) => parseInt(word, 16)),
    };
  // getRandomValues also works when the viewer is served over the local network.
  const parts = crypto.getRandomValues(new Int32Array(4));
  parts[1] = (parts[1] & ~0xf000) | 0x4000;
  parts[2] = (parts[2] & 0x3fffffff) | 0x80000000;
  return { type: 11, value: parts };
}
function storageData(device: Device, frequency?: Tag) {
  const fields: Record<string, Tag> = frequency ? { Freq: frequency } : {};
  return compound(
    device.entity,
    device.panel ? { top_left: objectTag({ ...fields, FilterAmount: int(1) }) } : fields
  );
}

// A single panel occupies one slot even without a selected network. Previewing
// it must never generate real network IDs or change the selected device.
export function previewBinding(device: Device | undefined, pos: Vec, point?: BindingPoint) {
  if (device?.tool === 'storage' && device.panel) return storageData(device);
  if (device?.tool === 'frog' && point?.kind === 'frog')
    return compound(device.entity, { PlacedYaw: float((frogYaw(pos, point.anchor.point) * 180) / Math.PI) });
}

export function placedPanel(device?: Device) {
  if (device?.tool === 'storage' && device.panel) return storageData(device, frequencyTag());
}

function fields(t?: Tag) {
  if (t && t.type !== 10) throw Error('无法读取仓储设备的配置，原配置已保留。');
  return (t?.value ?? {}) as Record<string, Tag>;
}

/** A previously unconfigured device gets its first network only on a successful placement. */
export function initializeNetwork(
  source: Cell,
  slot: string | undefined,
  placed: Cell,
  table: BindingTable
): Cell {
  const device = table.devices[source.state.name];
  const linked = table.devices[placed.state.name];
  if (!device || device.tool !== 'storage' || !table.storage.includes(source.state.name))
    throw Error('请重新选择仓储设备。');
  const data = fields(source.nbt),
    destination = fields(placed.nbt);
  const Freq = linked.panel ? fields(destination.top_left).Freq : destination.Freq;
  if (device.panel && !slot) throw Error('请对准工厂仪表中已有读数的那一格。');
  const original = slot ? fields(data[slot]) : data;
  if (!Freq || original.Freq) throw Error('无法确认原仓储网络，已保留设备配置。');
  const updated = slot ? { ...data, [slot]: objectTag({ ...original, Freq }) } : { ...data, Freq };
  return { ...source, nbt: compound(device.entity, updated) };
}

/** Exactly the configuration supplied at placement, with native BlockPos encoding for each game. */
export function placedBinding(
  id: string,
  pos: Vec,
  points: BindingPoint[],
  table: BindingTable,
  legacy: boolean
): Tag | undefined {
  const device = table.devices[id];
  if (!device) return;
  const problem = placementProblem(points, pos, table);
  if (problem) throw Error(problem);
  if (points.some((p) => p.kind !== device.tool)) throw Error('手上方块已经切换，请重新选点。');
  const first = points[0];
  if (device.tool === 'storage') {
    return storageData(device, frequencyTag(first?.kind === 'storage' ? first.frequency : undefined));
  }
  if (!first) return;
  const rel = relative(offsetFrom(first.pos, pos), legacy);
  switch (first.kind) {
    case 'display':
      return compound(device.entity, { TargetOffset: rel, TargetLine: int(0) });
    case 'track':
      return compound(device.entity, { TargetTrack: rel, TargetDirection: byte(first.positive) });
    case 'postbox':
    case 'frog':
      return compound(device.entity, portData(first, rel, legacy));
    case 'arm': {
      const value = points.map((p) => {
        if (p.kind !== 'arm') throw Error('动力臂选点已变化。');
        return objectTag({
          Pos: relative(offsetFrom(p.pos, pos), legacy),
          Mode: stringTag(p.mode),
          Type: stringTag(p.rule.type),
        });
      });
      return compound(device.entity, {
        InteractionPoints: { type: 9, listType: 10, value },
        Phase: stringTag('SEARCH_INPUTS'),
        TargetPointIndex: int(-1),
      });
    }
  }
}
