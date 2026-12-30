import { isAir, type Block, type State } from '../blueprint.ts';
import { gridKey, type Neighborhood } from '../neighborhood.ts';

export interface ModelIdentity {
  key: string;
  connected?: string;
  global?: boolean;
}
interface Entry {
  block: Block;
  state: State;
  index: number;
  model: ModelIdentity;
}
interface Group<T> {
  blocks: Block[];
  parts: T[];
  notes: Set<string>;
}
type MaterialPart = { material: unknown };
const samePosition = (a: Block, b: Block) =>
  a.pos[0] === b.pos[0] && a.pos[1] === b.pos[1] && a.pos[2] === b.pos[2];
/**
 * [块] 编辑后的模型分组
 * 负责: 用原渲染分组键复用模型，仅重建成员或几何改变的材质批次。
 * 接入: Viewer.load，完整加载和编辑共用同一个模型键生成器。
 * 别用于: 跨资源版本缓存；资源变更时重建整个索引。
 * 关键词: 局部刷新 连接纹理 撤销重做 模型复用
 */
export class EditGroups<T extends MaterialPart> {
  private entries = new Map<number | string, Entry>();
  private groups = new Map<string, Group<T>>();
  private bounds = '';
  private affected(world: Neighborhood) {
    const removed: (number | string)[] = [],
      rebound = new Set<number>();
    if (!this.entries.size)
      return { all: true, local: new Set<number | string>(), links: false, removed, rebound };
    const changed: Block[] = [];
    let links = false;
    const mark = (b: Block, s: State) => {
      if (s.name === 'create:chain_conveyor') links = true;
      changed.push(b);
    };
    for (const e of this.entries.values()) {
      const next = world.blockAt(e.block.pos);
      if (!next || isAir(world.blueprint.palette[next.state])) removed.push(gridKey(e.block.pos));
      // Undo and replacement can give a compacted palette index a new meaning.
      if (world.blueprint.palette[e.index] && world.blueprint.palette[e.index] !== e.state)
        rebound.add(e.index);
      if (
        !next ||
        next.state !== e.index ||
        next.nbt !== e.block.nbt ||
        world.blueprint.palette[next.state] !== e.state
      ) {
        mark(e.block, e.state);
        if (next && world.blueprint.palette[next.state].name === 'create:chain_conveyor') links = true;
      }
    }
    for (const b of world.blueprint.blocks)
      if (!this.entries.has(gridKey(b.pos)) && !isAir(world.blueprint.palette[b.state]))
        mark(b, world.blueprint.palette[b.state]);
    // Recomputing keys is cheaper than expanding the neighbourhood of a large fill.
    const local = new Set<number | string>(),
      all = changed.length > 512 || this.bounds !== world.blueprint.size.join(',');
    if (!all)
      for (const {
        pos: [x, y, z],
      } of changed) {
        for (let i = x - 1; i <= x + 1; i++)
          for (let j = y - 1; j <= y + 1; j++)
            for (let k = z - 1; k <= z + 1; k++) local.add(gridKey([i, j, k]));
        // The steam engine reads the crankshaft two cells away.
        for (const d of [-2, 2])
          local
            .add(gridKey([x + d, y, z]))
            .add(gridKey([x, y + d, z]))
            .add(gridKey([x, y, z + d]));
      }
    return { all, local, links, removed, rebound };
  }
  async update(
    world: Neighborhood,
    identify: (state: State, b: Block) => ModelIdentity,
    make: (state: State, b: Block, notes: Set<string>, n: number, total: number) => Promise<T[]>,
    release: (part: T) => void
  ) {
    const { all, local, links, removed, rebound } = this.affected(world);
    const entries = new Map<number | string, Entry>(),
      pending = new Map<string, Block[]>(),
      connected = new Map<Block, string>();
    const bp = world.blueprint,
      invalid = new Set<string>();
    for (const b of bp.blocks) {
      const state = bp.palette[b.state];
      if (isAir(state)) continue;
      const pos = gridKey(b.pos),
        old = this.entries.get(pos);
      // A wall can depend on the entire column above it, and controller membership
      // can change anywhere in an assembly. Their keys must always be checked.
      const affected =
        all ||
        local.has(pos) ||
        state.name.endsWith('_wall') ||
        state.name === 'create:steam_engine' ||
        old?.model.global;
      const model = old && !affected ? old.model : identify(state, b);
      if (
        (links && state.name === 'create:chain_conveyor') ||
        rebound.has(b.state) ||
        (rebound.size && affected)
      )
        invalid.add(model.key);
      if (!old || affected) entries.set(pos, { block: b, state, index: b.state, model });
      if (model.connected !== undefined) connected.set(b, model.connected);
      const blocks = pending.get(model.key);
      if (blocks) blocks.push(b);
      else pending.set(model.key, [b]);
    }
    const groups = new Map<string, Group<T>>(),
      dirty = new Set<T['material']>();
    const invalidate = (group: Group<T>) => {
      for (const p of group.parts) dirty.add(p.material);
    };
    let built = 0;
    for (const [key, blocks] of pending) {
      const prior = this.groups.get(key);
      if (prior && !invalid.has(key)) {
        if (
          prior.blocks.length !== blocks.length ||
          !blocks.every((b, i) => samePosition(b, prior.blocks[i]))
        )
          invalidate(prior);
        groups.set(key, { ...prior, blocks });
      } else {
        const first = blocks[0],
          notes = new Set<string>();
        const parts = await make(bp.palette[first.state], first, notes, ++built, pending.size);
        const group = { blocks, parts, notes };
        groups.set(key, group);
        invalidate(group);
      }
    }
    for (const [key, g] of this.groups)
      if (groups.get(key)?.parts !== g.parts) {
        invalidate(g);
        g.parts.forEach(release);
      }
    // Commit only after all requested models have built successfully.
    if (all) this.entries = entries;
    else {
      for (const pos of removed) this.entries.delete(pos);
      for (const [pos, entry] of entries) this.entries.set(pos, entry);
    }
    this.groups = groups;
    this.bounds = bp.size.join(',');
    return { groups, dirty, connected, built };
  }
}
