import { carriesTransportedItems } from '../block-families.ts';
import { crafterTarget } from '../adjacent-components.ts';
import { isAir, type Block, type Blueprint, type State } from '../blueprint.ts';
import { wheelsBeside } from '../crushing-wheels.ts';
import { directions, offset } from '../neighborhood.ts';
import { machineRecipes } from '../processing-efficiency.ts';
import type { RecipeEntry } from '../recipe-reader.ts';

export type WorkTarget = 'belt' | 'basin' | 'world';
export function workTarget(_state: State, target?: State): WorkTarget {
  if (target?.name === 'create:basin') return 'basin';
  return carriesTransportedItems(target) ? 'belt' : 'world';
}
export interface Station {
  head: Block;
  parts: Block[];
  operation: string;
  target: WorkTarget;
  types: readonly string[];
  problem?: string;
  transfers?: number;
  /** Blueprint saved only the two wheels. Never add blocks to the palette. */
  inferredPair?: boolean;
}
export interface StationIndex {
  stations: Station[];
  byHead: Map<Block, Station>;
  at: Map<string, Block>;
  byId: Map<string, Block[]>;
}
export interface StationMatch {
  label: string;
  count: number;
  blocks: Block[];
  description: string;
}
const cache = new WeakMap<Blueprint, StationIndex>();
export function invalidateStations(bp: Blueprint) {
  cache.delete(bp);
}

/** A directed grid has one exit. Build the entire grid before applying display filters.
 * A cycle (including two facing arrows) has no exit, even if a slice hides the loop. */
function crafterGrids(bp: Blueprint, blocks: Block[], at: Map<string, Block>): Station[] {
  const reverse = new Map<Block, Block[]>(),
    next = new Map<Block, Block>();
  for (const b of blocks) {
    const s = bp.palette[b.state],
      to = at.get(offset(b.pos, crafterTarget(s)).join(','));
    if (
      !to ||
      bp.palette[to.state].name !== s.name ||
      bp.palette[to.state].properties.facing !== s.properties.facing
    )
      continue;
    next.set(b, to);
    const from = reverse.get(to) ?? [];
    from.push(b);
    reverse.set(to, from);
  }
  const groups: Station[] = [],
    seen = new Set<Block>();
  const collect = (head: Block, cycle: boolean) => {
    if (seen.has(head)) return;
    const parts = [head],
      depth = [0];
    seen.add(head);
    for (let i = 0; i < parts.length; i++) {
      const b = parts[i],
        targets = reverse.get(b) ?? [],
        to = next.get(b);
      for (const n of cycle && to ? [...targets, to] : targets) {
        if (seen.has(n)) continue;
        seen.add(n);
        parts.push(n);
        depth.push(depth[i] + 1);
      }
    }
    groups.push({
      head,
      parts,
      operation: '动力合成',
      types: machineRecipes.mechanical_crafter,
      target: 'world',
      transfers: depth[depth.length - 1],
      problem: cycle ? '箭头形成回路，找不到合成出口' : undefined,
    });
  };
  for (const b of blocks) if (!next.has(b)) collect(b, false);
  for (const b of blocks) collect(b, true);
  return groups;
}

const controller = 'create:crushing_wheel_controller';
function wheelStations(bp: Blueprint, wheels: Block[], at: Map<string, Block>): Station[] {
  const gaps = new Map<string, Station[]>(),
    uses = new Map<Block, number>();
  for (const head of wheels) {
    const state = bp.palette[head.state],
      axis = 'xyz'.indexOf(state.properties.axis ?? '');
    if (!state.properties.axis || axis < 0) continue;
    for (let i = 0; i < 3; i++) {
      if (i === axis) continue;
      const pos: Block['pos'] = [...head.pos];
      pos[i]++;
      const middle = pos.join(','),
        occupied = at.get(middle);
      if (occupied && !isAir(bp.palette[occupied.state])) continue;
      pos[i]++;
      const other = at.get(pos.join(','));
      if (!other) continue;
      const s = bp.palette[other.state];
      if (s.name !== state.name || s.properties.axis !== state.properties.axis) continue;
      const options = gaps.get(middle) ?? [];
      options.push({
        head,
        parts: [head, other],
        inferredPair: true,
        operation: 'crushing_wheel_controller',
        target: 'world',
        types: machineRecipes.crushing_wheel_controller,
      });
      gaps.set(middle, options);
      for (const b of [head, other]) uses.set(b, (uses.get(b) ?? 0) + 1);
    }
  }
  // Ambiguous pairings cannot contribute multiple independent capacities.
  return [...gaps.values()].flatMap((g) =>
    g.length === 1 && g[0].parts.every((b) => uses.get(b) === 1) ? g : []
  );
}

export function stationIndex(bp: Blueprint): StationIndex {
  const cached = cache.get(bp);
  if (cached) return cached;
  const at = new Map<string, Block>(),
    byId = new Map<string, Block[]>();
  for (const block of bp.blocks) {
    at.set(block.pos.join(','), block);
    const id = bp.palette[block.state].name,
      list = byId.get(id) ?? [];
    list.push(block);
    byId.set(id, list);
  }
  const stations = crafterGrids(bp, byId.get('create:mechanical_crafter') ?? [], at);
  for (const [id, types] of Object.entries(machineRecipes)) {
    if (id === 'mechanical_crafter' || id === 'crushing_wheel') continue;
    for (const head of byId.get('create:' + id) ?? []) {
      const state = bp.palette[head.state],
        props = state.properties;
      const station: Station = { head, operation: id, types, parts: [head], target: 'world' };
      if (['mechanical_press', 'mechanical_mixer', 'spout', 'deployer'].includes(id)) {
        const d = id === 'deployer' ? directions[props.facing] : directions.down;
        const work =
          d &&
          at.get(
            offset(
              head.pos,
              d.map((v) => v * 2)
            ).join(',')
          );
        const target = workTarget(state, work && bp.palette[work.state]);
        station.target = target;
        if (id === 'mechanical_press') {
          station.types = [target === 'basin' ? 'create:compacting' : 'create:pressing'];
          station.operation = target === 'basin' ? '自动打包' : '冲压';
        } else if (id === 'mechanical_mixer') {
          station.operation = '自动搅拌';
          if (target !== 'basin') station.problem = '下方两格缺少工作盆';
        } else if (id === 'spout' && target !== 'belt')
          station.problem = '未找到承接注液物品的传送带或置物台';
        else if (id === 'deployer' && props.mode === 'punch') station.problem = '攻击模式不执行配方';
        if (work && !station.problem && target !== 'world' && (target !== 'basin' || id !== 'deployer'))
          station.parts.push(work);
      } else if (id === 'crushing_wheel_controller') {
        const pair = wheelsBeside(bp, head, (pos) => at.get(pos.join(',')));
        if (pair.length === 2) station.parts = pair;
        else station.problem = '缺少成对的粉碎轮';
      } else if (id === 'mechanical_saw' && props.facing !== 'up')
        station.problem = '只有朝上的固定动力锯能切割配方';
      stations.push(station);
    }
  }
  stations.push(...wheelStations(bp, byId.get('create:crushing_wheel') ?? [], at));
  const byHead = new Map<Block, Station>();
  for (const s of stations) {
    byHead.set(s.head, s);
    if (s.transfers !== undefined) for (const b of s.parts) byHead.set(b, s);
  }
  const index = { stations, byHead, at, byId };
  cache.set(bp, index);
  return index;
}

/** Physical capacity only. A large enough grid still needs the right input pattern. */
function fitsGrid(s: Station, r: RecipeEntry) {
  if (r.inputs.filter((slot) => slot.options.length).length > s.parts.length) return false;
  if (!r.grid) return true;
  const origin = s.head.pos,
    slots = new Set(
      s.parts.map((b) => [b.pos[0] - origin[0] + b.pos[2] - origin[2], origin[1] - b.pos[1]].join(','))
    );
  const { width } = r.grid;
  const used = r.inputs.flatMap((slot, i) =>
    slot.options.length ? [[i % width, Math.floor(i / width)]] : []
  );
  if (!used.length) return true;
  for (const slot of slots) {
    const [x, y] = slot.split(',').map(Number);
    if (
      [1, -1].some((sign) =>
        used.every(([u, v]) => slots.has([x + sign * (u - used[0][0]), y + v - used[0][1]].join(',')))
      )
    )
      return true;
  }
  return false;
}
export function matchingStations(
  bp: Blueprint,
  ids: string[],
  type: string,
  recipe?: RecipeEntry
): StationMatch[] {
  const { stations, byId } = stationIndex(bp),
    groups: StationMatch[] = [];
  for (const id of new Set(ids)) {
    if (id === 'create:crushing_wheel') continue;
    const physical = byId.get(id) ?? [];
    if (!physical.length && id !== controller) continue;
    const known = id.startsWith('create:') && Object.hasOwn(machineRecipes, id.slice(7));
    const list = known
      ? stations.filter(
          (s) =>
            (s.inferredPair ? controller : bp.palette[s.head.state].name) === id &&
            !s.problem &&
            s.types.includes(type)
        )
      : undefined;
    const crafter = id === 'create:mechanical_crafter';
    const matched = list?.filter((s) => !crafter || !recipe || fitsGrid(s, recipe));
    const count = matched?.length ?? physical.length;
    if (!count) continue;
    const blocks = matched ? [...new Set(matched.flatMap((s) => s.parts))] : physical;
    const label = crafter
      ? '动力合成器'
      : id === 'create:crushing_wheel_controller'
        ? '粉碎轮组'
        : type === 'create:compacting'
          ? '压机＋工作盆'
          : type === 'create:mixing'
            ? '搅拌器＋工作盆'
            : '';
    const inferred = matched?.filter((s) => s.inferredPair).length;
    const description = inferred
      ? inferred + ' 组按平行轮对和空轮缝推断，未保存控制器。需两轮相向转动并正常供料。'
      : crafter
        ? '按箭头汇入同一出口分组，' + blocks.length + ' 格。仅核对可用格位，未验证实际摆料。'
        : '按蓝图结构统计，未验证供料、转速和运行条件。';
    groups.push({ label, count, blocks, description });
  }
  return groups;
}
