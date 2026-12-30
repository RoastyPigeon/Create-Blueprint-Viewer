import { linkButton, posText } from './list-parts.ts';
import { MIXED, PACKAGES } from './cargo-kinds.ts';
import type { Block, Blueprint } from './blueprint.ts';
import type { KineticMode, KineticOverlay } from './kinetic-overlay.ts';
import { formatRpm } from './kinetic-speeds.ts';
import { needSummary, stressLabel, stressNeed } from './kinetic-stress.ts';
import { setBlockLabel } from './block-label.ts';

import { plain } from './nbt.ts';
import { targetReader } from './machine-targets.ts';
import { offset } from './neighborhood.ts';
import { signalNeighbors, type SignalEdge } from './redstone-graph.ts';

// One selected block, seen through every 彩虹调试 view at once, so the player does not
// have to switch modes to learn how it is driven, fed, controlled and carried.
/** `blocks` marks a line that names blocks: it is drawn as `before` + icon chips (up to three) + the rest. */
export interface RoleBlocks {
  before: string;
  blocks: Block[];
}
export interface Role {
  mode: KineticMode;
  title: string;
  lines: string[];
  blocks?: Map<number, RoleBlocks>;
  readoutLine?: number;
}
const listed = (blocks: Block[], name: (b: Block) => string, limit = 3) => {
  const unique = [...new Set(blocks)];
  return (
    unique
      .slice(0, limit)
      .map((b) => name(b) + ' ' + posText(b))
      .join('、') + (unique.length > limit ? ` 等 ${unique.length} 处` : '')
  );
};

export function selectionRoles(
  overlay: KineticOverlay,
  bp: Blueprint,
  block: Block,
  name: (b: Block) => string
): Role[] {
  const roles: Role[] = [];
  overlay.ensureNetworks(bp);
  const group = overlay.data?.byBlock.get(block);
  if (
    group &&
    (group.nodes.length > 1 ||
      ['create:gantry_shaft', 'create:gantry_carriage'].includes(bp.palette[block.state].name))
  ) {
    const lines = [`第 ${group.index} 网 · ${group.nodes.length} 个部件`];
    const info = overlay.powerInfo(bp, group),
      node = group.nodes.find((n) => n.block === block);
    if (node?.ports.poweredGantry !== undefined)
      lines.push(
        node.ports.poweredGantry
          ? '起重机 · 通电传动，可与滑块传递转速'
          : '起重机 · 移动模式，不向滑块传递转速'
      );
    if (node?.ports.carriageFacing)
      lines.push(
        node.neighbors.some((n) => n.ports.poweredGantry)
          ? '起重机 · 已与传动杆接合'
          : '起重机 · 未与传动杆接合'
      );
    const speed = node && info?.result?.speeds.get(node);
    const motor = overlay.simulation;
    const manual =
      motor && overlay.data?.byBlock.get(motor.source) === group ? overlay.analysis.simulate(bp) : undefined;
    if (manual && node) {
      const v = manual.speeds.get(node);
      lines.push(
        '当前模拟 · ' +
          (v === undefined || manual.conflicts.length || manual.unverified.has(node)
            ? '转速待确认'
            : formatRpm(v))
      );
    }
    if (manual && info?.sources.length) lines.push('原蓝图（未加模拟动力源）');
    if (!info?.sources.length) {
      lines.push('当前动力网络没有自带动力源');
      if (!manual && node) {
        const need = stressNeed(bp, group, node);
        if (need.consumers || need.conflicts) lines.push(needSummary(need));
      }
    } else if (speed !== undefined) lines.push((manual ? '原转速 ' : '蓝图推算转速 ') + formatRpm(speed));
    else lines.push('动力源：' + info.sources.map((s) => s.note).join('；'));
    if (info?.stress)
      lines.push((manual && info.sources.length ? '原蓝图 · ' : '蓝图') + stressLabel(info.stress));
    roles.push({ mode: 'power', title: '动力', lines });
  }
  const transport = overlay.ensureTransport(bp),
    route = transport.byBlock.get(block);
  if (route !== undefined) {
    // The controller between crushing wheels is invisible; a wheel stands for it.
    const seen = (b: Block) => transport.wheelsOf.get(b)?.[0] ?? b;
    const own = new Set([block, ...(transport.controllersOf.get(block) ?? [])]),
      edges = [...own].flatMap((b) => transport.incident.get(b) ?? []);
    const inputs = edges.filter((e) => e.directed && own.has(e.to)).map((e) => seen(e.from));
    const outputs = edges.filter((e) => e.directed && own.has(e.from)).map((e) => seen(e.to));
    const open = edges.filter((e) => !e.directed).map((e) => seen(own.has(e.from) ? e.to : e.from));
    const cargo = transport.cargo.blocks.get(block)!;
    const lines = [
        `第 ${route + 1} 组物流走线` +
          (cargo === PACKAGES
            ? ' · 包裹'
            : cargo === MIXED
              ? ' · ' + (/packager$/.test(bp.palette[block.state].name) ? '物品与包裹' : '可能混运物品与包裹')
              : ''),
      ],
      refs = new Map<number, RoleBlocks>();
    const named = (before: string, blocks: Block[]) => {
      refs.set(lines.length, { before, blocks });
      lines.push(before + listed(blocks, name));
    };
    if (inputs.length) named('进料来自 ', inputs);
    const state = bp.palette[block.state];
    if (state.name === 'create:weighted_ejector') {
      const n = plain(block.nbt) ?? {};
      const launch = targetReader(state, n)?.(state, n).find((t) => t.kind === 'launch')?.offset;
      const landing = launch && offset(block.pos, launch);
      const at = landing?.join(',');
      const receiver = outputs.find((b) => b.pos.join(',') === at);
      if (overlay.locked(bp, block)) lines.push('红石锁定 · 暂停弹射');
      else if (transport.exits.has(block))
        lines.push('弹射落点 ' + (landing ? '(' + landing.join(', ') + ') ' : '') + '没有接收端');
      else if (receiver) named('弹射至 ', [receiver]);
      const other = outputs.filter((b) => b !== receiver);
      if (other.length) named('相邻设备取料 ', other);
    } else if (outputs.length) named('出料送往 ', outputs);
    if (open.length) named('方向待定的相邻环节 ', open);
    roles.push({ mode: 'transport', title: '物流', lines, blocks: refs });
  }
  const graph = overlay.ensureRedstone(bp),
    base = graph.headToBase.get(block) ?? block;
  const neighbors = signalNeighbors(graph, base, overlay.signalValues);
  const peer = (edge:SignalEdge)=>edge.from===base?edge.to:edge.from;
  const incoming=neighbors.incoming.map(peer), outgoing=neighbors.outgoing.map(peer), adjacent=neighbors.adjacent.map(peer);
  if (incoming.length || outgoing.length || adjacent.length) {
    const lines: string[] = [],
      refs = new Map<number, RoleBlocks>();
    if (incoming.length) {
      refs.set(lines.length, { before: '受 ', blocks: incoming });
      lines.push('受 ' + listed(incoming, name) + ' 控制');
    }
    if (outgoing.length) {
      refs.set(lines.length, { before: '信号送往 ', blocks: outgoing });
      lines.push('信号送往 ' + listed(outgoing, name));
    }
    if (adjacent.length) {
      const before = bp.palette[base.state].name === 'minecraft:redstone_wire' ? '相邻红石粉 ' : '相接触点 ';
      refs.set(lines.length, { before, blocks: adjacent });
      lines.push(before + listed(adjacent, name));
    }
    const value = overlay.signalValues?.levels.get(base);
    const readoutLine = value === undefined ? undefined : lines.push('当前输入强度 ' + value) - 1;
    roles.push({ mode: 'redstone', title: '红石', lines, blocks: refs, readoutLine });
  }
  const structure = overlay.dynamicOf(block);
  if (structure) {
    const own = structure.anchor === block;
    roles.push({
      mode: 'dynamic',
      title: '动态结构',
      lines: [
        own
          ? `组装器 · 带动第 ${structure.index} 处，${structure.members.length} 个方块`
          : `属于第 ${structure.index} 处 · 由 ${name(structure.anchor)} ${posText(structure.anchor)} 带动`,
        overlay.assembled.has(structure) ? '已模拟组装' : '未组装，按静止方块计入其他网络',
      ],
    });
  }
  return roles;
}

export function showSelectionRoles(
  host: HTMLElement,
  roles: Role[],
  current: KineticMode,
  open: (mode: KineticMode) => void,
  bp?: Blueprint,
  name?: (b: Block) => string,
  locate?: (b: Block) => void
) {
  host.replaceChildren();
  host.hidden = !roles.length;
  if (!roles.length) return;
  const title = document.createElement('small');
  title.className = 'config-title';
  title.textContent = '在各网络中 · 只读';
  host.append(title);
  for (const role of roles) {
    const row = document.createElement('div');
    row.className = 'selection-role' + (role.mode === current ? ' current' : '');
    const head = document.createElement('strong');
    head.textContent = role.title;
    const text = document.createElement('span');
    role.lines.forEach((line, i) => {
      if (i) text.append('\n');
      if (role.readoutLine === i) {
        const reading = document.createElement('span');
        reading.className = 'selection-reading';
        reading.textContent = line;
        text.append(reading);
        return;
      }
      const ref = role.blocks?.get(i);
      if (!ref || !bp || !name) {
        text.append(line);
        return;
      }
      // Named blocks as icon chips; the rest of the sentence (such as 控制) stays as text.
      const unique = [...new Set(ref.blocks)],
        shown = unique.slice(0, 3);
      const tail = line.slice(ref.before.length + listed(ref.blocks, name).length);
      text.append(ref.before);
      shown.forEach((b) => {
        const chip = locate ? linkButton('', () => locate(b)) : document.createElement('span');
        chip.classList.add('block-chip');
        if (locate) chip.title = '定位 ' + posText(b);
        setBlockLabel(chip, bp.palette[b.state], name(b), b.pos);
        text.append(chip);
      });
      if (unique.length > 3) text.append(` 等 ${unique.length} 处`);
      text.append(tail);
    });
    row.append(head, text);
    if (role.mode !== current) row.append(linkButton('切换到此视图', () => open(role.mode)));
    host.append(row);
  }
}
