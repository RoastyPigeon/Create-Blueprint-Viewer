import { plain, type Tag } from '../nbt.ts';
import { savedPosition } from '../saved-position.ts';
import { bindingLimits, offsetFrom, samePos } from './binding-targets.ts';
import type { BindingTable } from '../session/binding-manifest.ts';
import type { Vec } from './region.ts';
import type { Cell, Change } from './history.ts';
import { relative, stringTag } from './binding-data.ts';
import { resolveFrogTarget } from '../frogport.ts';

/** Count only retained ports which lose a previously resolvable target. */
export function disconnectedPorts(
  changes: Change[],
  cells: Iterable<Cell>,
  before: (pos: Vec) => Cell | undefined,
  after: (pos: Vec) => Cell | undefined,
  table: BindingTable
) {
  const wheel = (cell?: Cell) => (cell && Object.hasOwn(table.chain, cell.state.name) ? cell : undefined);
  if (!changes.some((c) => wheel(c.before) && (!wheel(c.after) || c.before?.nbt !== c.after?.nbt))) return 0;
  const connected = (cell: Cell, read: typeof before) =>
    !!resolveFrogTarget(cell, (pos) => wheel(read(pos))).point;
  let count = 0;
  for (const cell of cells) {
    if (!cell.nbt || table.devices[cell.state.name]?.tool !== 'frog') continue;
    const next = after(cell.pos);
    if (next?.nbt === cell.nbt && connected(cell, before) && !connected(next, after)) count++;
  }
  return count;
}

function fields(nbt?: Tag): Record<string, Tag> {
  if (nbt && nbt.type !== 10) throw Error('链轮配置无法识别，已保留原数据。');
  return (nbt?.value as Record<string, Tag>) ?? {};
}
function connections(cell: Cell) {
  const list = fields(cell.nbt).Connections;
  if (!list) return [] as Vec[];
  if (list.type !== 9) throw Error('链轮连接列表无法识别，已保留原数据。');
  return (list.value as Tag[]).map((t) => {
    const pos = savedPosition(plain(t));
    if (!pos) throw Error('链轮连接坐标无法识别，已保留原数据。');
    return pos;
  });
}
function wheel(cell: Cell, entity: string, offsets: Vec[], legacy: boolean): Cell {
  const old = fields(cell.nbt);
  const Connections: Tag = {
    type: 9,
    listType: legacy ? 10 : 11,
    value: offsets.map((p) => relative(p, legacy)),
  };
  return { ...cell, nbt: { type: 10, value: { id: stringTag(entity), ...old, Connections } } };
}

export function chainProblem(from: Cell, to: Cell | undefined, table: BindingTable) {
  const limits = bindingLimits(table);
  const full = (c: Cell) => connections(c).length >= limits.maxChainConveyorConnections;
  if (full(from) || (to && full(to)))
    return '每台链轮最多连接 ' + limits.maxChainConveyorConnections + ' 条锁链。';
  if (!to) return;
  const offset = offsetFrom(to.pos, from.pos);
  const distance = Math.hypot(...offset);
  if (!distance) return '请选择另一台锁链传动轮。';
  if (distance < 2.5) return '链轮太近，请至少间隔 2.5 格。';
  if (distance >= limits.maxChainConveyorLength)
    return '链轮距离需小于 ' + limits.maxChainConveyorLength + ' 格。';
  if (Math.abs(offset[1]) > Math.hypot(offset[0], offset[2]) - 1.5) return '锁链太陡，请拉开水平距离。';
  if (
    connections(from).some((d) => samePos(d, offset)) ||
    connections(to).some((d) => samePos(d, offsetFrom(from.pos, to.pos)))
  )
    return '这两台链轮已经连接。';
}

export function connectWheels(a: Cell, b: Cell, table: BindingTable, legacy: boolean) {
  const error = chainProblem(a, b, table);
  if (error) throw Error(error);
  return [a, b].map((cell, i) => {
    const entity = table.chain[cell.state.name];
    if (!entity) throw Error('请选择两台锁链传动轮。');
    return wheel(cell, entity, [...connections(cell), offsetFrom(i ? a.pos : b.pos, cell.pos)], legacy);
  });
}

/** Removing or replacing a wheel also removes only its backlinks, in the same history step. */
export function disconnectWheels(
  changes: Change[],
  read: (p: Vec) => Cell | undefined,
  write: (p: Vec, c: Cell) => void,
  wheels: BindingTable['chain']
) {
  for (const { before, after, pos } of changes) {
    if (!before || !Object.hasOwn(wheels, before.state.name) || !before.nbt || before.nbt === after?.nbt)
      continue;
    const kept = after && Object.hasOwn(wheels, after.state.name) ? connections(after) : [];
    for (const delta of connections(before)) {
      if (kept.some((d) => samePos(d, delta))) continue;
      const other: Vec = [pos[0] + delta[0], pos[1] + delta[1], pos[2] + delta[2]];
      const peer = read(other);
      if (!peer?.nbt || !Object.hasOwn(wheels, peer.state.name)) continue;
      const list = connections(peer),
        reverse = offsetFrom(pos, other);
      const remaining = list.filter((d) => !samePos(d, reverse));
      if (remaining.length !== list.length)
        write(
          other,
          wheel(peer, wheels[peer.state.name], remaining, fields(peer.nbt).Connections.listType === 10)
        );
    }
  }
}
