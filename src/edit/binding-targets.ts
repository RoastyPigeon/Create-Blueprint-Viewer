import { Vector3 } from 'three';
import { plain } from '../nbt.ts';
import { networkUUID } from '../storage-networks.ts';
import { panelSlots, pickedPanelSlot } from '../factory-panels.ts';
import type { State, Block } from '../blueprint.ts';
import { portAnchor, type PortAnchor } from '../chain-geometry.ts';
import {
  stateValue,
  defaultLimits,
  builtInBindings,
  type DeviceKind,
  type BindingTable,
  type PointMode,
  type ArmPoint,
} from '../session/binding-manifest.ts';
import type { Vec } from './region.ts';
export type BindingTool = DeviceKind | 'chain';
export function bindingTool(
  id?: string,
  table: BindingTable | null = builtInBindings
): BindingTool | undefined {
  if (!id || !table) return;
  if (id === 'minecraft:chain' && Object.keys(table.chain).length) return 'chain';
  return table.devices[id]?.tool;
}
export const bindingTips: Record<BindingTool, string> = {
  track: '右键选非交叉轨道，再放置设备',
  storage: '右键读取仓储网络，再放置设备',
  display: '右键选显示目标，再贴在数据来源上放置',
  arm: '右键选点，再点切换取放 · 左键取消选点',
  chain: '右键点两台锁链传动轮，连接锁链',
  frog: '右键选链轮或链条上的位置，再放置蛙港',
  postbox: '右键选车站，再放置邮箱',
};

interface Target {
  pos: Vec;
}
export type BindingPoint = Target &
  (
    | { kind: 'arm'; rule: ArmPoint; mode: PointMode }
    | { kind: 'frog'; anchor: PortAnchor }
    | { kind: 'track'; positive: boolean; axis: [number, number] }
    | { kind: 'storage'; frequency?: string; slot?: string }
    | { kind: 'chain' | 'display' | 'postbox' }
  );

export function bindingLimits(table: BindingTable | null) {
  return { ...defaultLimits, ...table?.limits };
}
export function targetAt(
  table: BindingTable | null,
  tool: BindingTool,
  b: Block,
  state: State,
  at: (pos: Vec) => State | undefined,
  hit?: Vector3,
  look?: Vector3
): BindingPoint | undefined {
  if (!table) return;
  const id = state.name,
    pos = b.pos;
  switch (tool) {
    case 'display':
      if (table.display.includes(id)) return { kind: tool, pos };
      break;
    case 'postbox':
      if (table.station.includes(id)) return { kind: tool, pos };
      break;
    case 'chain':
      if (Object.hasOwn(table.chain, id)) return { kind: tool, pos };
      break;
    case 'frog':
      if (Object.hasOwn(table.chain, id)) return { kind: tool, pos, anchor: portAnchor(b, hit) };
      break;
    case 'storage': {
      if (!table.storage.includes(id)) return;
      const n = plain(b.nbt);
      const panel = table.devices[id]?.panel;
      const slot = panel
        ? hit
          ? pickedPanelSlot(state, b, hit)
          : panelSlots.find((k) => n?.[k]?.Freq)
        : undefined;
      // Even before the first network exists, Shift must not erase a registered device.
      return { kind: tool, pos, frequency: networkUUID(slot ? n?.[slot]?.Freq : n?.Freq), slot };
    }
    case 'track': {
      const index = stateValue(table.tracks[id], state);
      const axis = index && table.trackAxes[index - 1];
      if (axis) return { kind: tool, pos, axis, positive: !!look && look.x * axis[0] + look.z * axis[1] < 0 };
      break;
    }
    case 'arm': {
      const index = stateValue(table.arm[id], state);
      if (!index) return;
      const rule = table.pointTypes[index - 1];
      if (!rule) return;
      if (rule.type === 'create:belt' && table.tunnels.includes(at([pos[0], pos[1] + 1, pos[2]])?.name ?? ''))
        return;
      return { kind: tool, pos, rule, mode: rule.first };
    }
  }
}

export function bindingIntent(target: BindingPoint | undefined, shift: boolean) {
  return target ? (shift ? 'force' : 'select') : shift ? 'replace' : 'place';
}
export const samePos = (a: Vec, b: Vec) => a.every((v, i) => v === b[i]);
export const offsetFrom = (p: Vec, base: Vec): Vec => [p[0] - base[0], p[1] - base[1], p[2] - base[2]];
export const pointCenter = (t: BindingPoint) =>
  t.kind === 'frog' ? t.anchor.point : new Vector3(...t.pos).addScalar(0.5);

export function selectBinding(points: BindingPoint[], target: BindingPoint) {
  if (target.kind !== 'arm') return [target];
  const prior = points.find((p) => samePos(p.pos, target.pos));
  if (prior?.kind !== 'arm') return [...points, target];
  return points.map((p) =>
    p === prior
      ? { ...target, mode: prior.mode === target.rule.first ? target.rule.alternate : target.rule.first }
      : p
  );
}
