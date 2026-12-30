import { isAir, type Block, type Blueprint, type State } from '../blueprint.ts';
import type { GlueRegion } from '../glue.ts';
import type { Catalog } from '../session/catalog-manifest.ts';
import { initializeNetwork, placedBinding, placedPanel } from './binding-data.ts';
import type { BindingPoint } from './binding-targets.ts';
import { connectWheels, disconnectedPorts, disconnectWheels } from './chain-bindings.ts';
import { builtInBindings, type BindingTable } from '../session/binding-manifest.ts';
import type { GroundSupport } from './placement-rules.ts';
import { assemble } from './assembly.ts';
import { beltLine } from './belts.ts';
import { Neighborhood, gridKey } from '../neighborhood.ts';
import { axes, contains, spanLimit, volume, type Region, type Vec } from './region.ts';

export type Operation = 'fill' | 'empty' | 'replace' | 'clear' | 'shell';
export interface Request {
  title: string;
  box: Region;
  operation: Operation;
  material?: State;
  match?: string;
}
export interface Cell {
  pos: Vec;
  state: State;
  nbt?: Block['nbt'];
}
export interface Change {
  pos: Vec;
  before?: Cell;
  after?: Cell;
}
interface Frame {
  shift: Vec;
  size: Vec;
}
export interface Step extends Frame {
  title: string;
  /** Input that produced this edit, independent of its translated title and of undo/redo. */
  input?: 'walk-single' | 'walk-region';
  changes: Change[];
  lost: number;
  configured: number;
  touched: Set<string>;
  adhesive?: { before: GlueRegion[]; after: GlueRegion[] };
  adjacent?: number;
  disconnectedPorts?: number;
}
// Editor-generated connection data can be reconstructed. Any other fields may be
// player configuration, inventory or private addon data and require a warning.
const derived = new Set(['id', 'LastKnownPos', 'Controller', 'Size', 'Height', 'Length', 'Window']);
function configured(cell?: Cell) {
  if (!cell?.nbt) return false;
  if (
    cell.nbt.type === 10 &&
    (cell.state.name === 'create:andesite_tunnel' || cell.state.name === 'create:brass_tunnel')
  )
    return Object.keys(cell.nbt.value as object).some((k) => !['id', 'Sides', 'Flaps'].includes(k));
  if (cell.state.name === 'create:belt' && cell.nbt.type === 10)
    return Object.entries(cell.nbt.value as Record<string, import('../nbt.ts').Tag>).some(
      ([k, tag]) =>
        !['id', 'Index', 'Length', 'IsController', 'Controller', 'NeedsSpeedUpdate'].includes(k) &&
        !(k === 'Casing' && tag.value === 'NONE')
    );
  if (
    cell.nbt.type !== 10 ||
    !['create:item_vault', 'create:fluid_tank', 'create:creative_fluid_tank'].includes(cell.state.name)
  )
    return true;
  return Object.keys(cell.nbt.value as object).some((k) => !derived.has(k));
}
const limit = 200_000;
const zero = (): Vec => [0, 0, 0];
export const translate = (pos: Vec, delta: Vec): Vec => [
  pos[0] + delta[0],
  pos[1] + delta[1],
  pos[2] + delta[2],
];
const delta = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const empty = (s: State) => isAir(s) && s.name !== 'minecraft:structure_void';
const keyOf = (s: State) =>
  JSON.stringify([s.name, Object.entries(s.properties).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);
function checkBox(box: Region) {
  if (
    axes.some(
      (i) =>
        !Number.isSafeInteger(box.min[i]) ||
        Math.abs(box.min[i]) > spanLimit * 2 ||
        !Number.isInteger(box.size[i]) ||
        box.size[i] < 1 ||
        box.size[i] > spanLimit
    )
  )
    throw Error('选区超出可编辑范围。');
}
function* positions(box: Region, shell: boolean) {
  const [w, h, d] = box.size;
  const n = volume(box) - (shell ? box.size.reduce((v, i) => v * Math.max(0, i - 2), 1) : 0);
  if (n > limit) throw Error('操作范围超过 20 万格，请缩小选区。');
  for (let x = 0; x < w; x++)
    for (let y = 0; y < h; y++) {
      const stride = shell && x > 0 && x < w - 1 && y > 0 && y < h - 1 ? Math.max(1, d - 1) : 1;
      for (let z = 0; z < d; z += stride) yield translate(box.min, [x, y, z]);
    }
}
function shiftedEntities(bp: Blueprint, d: Vec) {
  const move = <T extends { pos: Vec }>(item: T) => ({ ...item, pos: translate(item.pos, d) });
  return {
    glue: bp.glue?.map((g) => ({ ...g, min: translate(g.min, d), max: translate(g.max, d) })),
    recipeBoards: bp.recipeBoards?.map(move),
    itemFrames: bp.itemFrames?.map(move),
    droppedItems: bp.droppedItems?.map(move),
    minecarts: bp.minecarts?.map(move),
  };
}

/** Coordinates in changes stay relative to the imported origin. Only the displayed
 * blueprint is normalized. No renderer objects or whole scenes in the undo stack. */
export class EditHistory {
  private base: Blueprint;
  private initial = new Map<number | string, Cell>();
  private cells = new Map<number | string, Cell>();
  private steps: Step[] = [];
  private cursor = 0;
  private adhesive: GlueRegion[];
  profiles?: Catalog['structures'];
  bindings: BindingTable | null = builtInBindings;
  ground?: GroundSupport;
  constructor(bp: Blueprint, saved: (b: Block) => number = (b) => b.state) {
    this.adhesive = bp.glue ?? [];
    this.base = {
      ...bp,
      palette: bp.palette.slice(),
      size: [...bp.size],
      blocks: [],
    };
    for (const b of bp.blocks) {
      this.initial.set(gridKey(b.pos), { pos: b.pos, state: bp.palette[saved(b)], nbt: b.nbt });
    }
    this.cells = new Map(this.initial);
  }
  snapshot() {
    return { base: this.base, initial: this.initial, steps: this.steps, cursor: this.cursor };
  }
  static restore(data: ReturnType<EditHistory['snapshot']>) {
    const h = new EditHistory(data.base);
    h.initial = data.initial;
    h.cells = new Map(h.initial);
    h.steps = data.steps;
    h.cursor = data.cursor;
    for (let i = 0; i < h.cursor; i++) h.apply(h.steps[i], true);
    return h;
  }
  current() {
    return this.materialize(this.frame);
  }
  checkAdditional(count: number) {
    if (this.cells.size + count <= limit) return;
    // Air entries in an imported structure can be reused without growing the file.
    for (const c of this.cells.values())
      if (!empty(c.state) && ++count > limit)
        throw Error('修改后超过 20 万个方块条目，请改用单片或减少份数。');
  }
  get index() {
    return this.cursor;
  }
  get entries(): readonly Step[] {
    return this.steps;
  }
  get frame(): Frame {
    return this.steps[this.cursor - 1] ?? { shift: zero(), size: this.base.size };
  }
  plan({ title, box, operation, material, match }: Request): Step {
    checkBox(box);
    if (operation !== 'clear' && material?.name === 'create:belt')
      throw Error('传送带请用右键依次点两端，或复制完整传送带。');
    if (operation !== 'clear' && (!material || isAir(material)))
      throw Error('请先从方块库选择要放置的方块。');
    if (operation === 'replace' && !match) throw Error('请指定被替换的方块。');
    const { shift, size } = this.frame;
    const next: Step = {
      title,
      shift: [...shift],
      size: [...size],
      changes: [],
      lost: 0,
      configured: 0,
      touched: new Set(),
    };
    const state = operation === 'clear' ? undefined : material;
    const materialKey = state && keyOf(state);
    const device = state && this.bindings?.devices[state.name];
    const equal = new Map<State, boolean>();
    let count = this.cells.size;
    const apply = (pos: Vec, before?: Cell) => {
      if (operation === 'empty' && before && !empty(before.state)) return;
      if (operation === 'replace' && before?.state.name !== match) return;
      if (!state && (!before || empty(before.state))) return;
      const same = before?.state.name === state?.name;
      if (before && same) {
        if (!equal.has(before.state)) equal.set(before.state, keyOf(before.state) === materialKey);
        if (equal.get(before.state)) return;
      }
      if (configured(before)) {
        next.configured++;
        if (!same) next.lost++;
      }
      if (before) next.touched.add(before.state.name);
      if (state) next.touched.add(state.name);
      const after = state ? { pos, state, nbt: same ? before?.nbt : placedPanel(device) } : undefined;
      next.changes.push({ pos, before, after });
      count += Number(!!after) - Number(!!before);
      for (const i of axes) {
        const max = Math.max(next.size[i] - next.shift[i], pos[i] + 1);
        next.shift[i] = Math.max(next.shift[i], -pos[i]);
        next.size[i] = max + next.shift[i];
        if (next.size[i] > spanLimit) throw Error('扩建后单轴超过 4096 格。');
      }
    };
    const stable = { min: delta(box.min, shift), size: box.size };
    if (operation === 'replace' || operation === 'clear') {
      for (const cell of this.cells.values()) {
        if (contains(stable, cell.pos)) apply(cell.pos, cell);
      }
    } else
      for (const pos of positions(stable, operation === 'shell')) apply(pos, this.cells.get(gridKey(pos)));
    if (count > limit) throw Error('修改后超过 20 万个方块条目。');
    return this.finish(next);
  }
  private finish(step: Step) {
    const changes = new Map(step.changes.map((c) => [gridKey(c.pos), c]));
    // A batch replacement must not leave a detached half with a stale controller.
    if (step.changes.some((c) => c.before?.state.name === 'create:belt')) {
      const bp = this.current(),
        world = new Neighborhood(bp),
        seen = new Set<number | string>();
      for (const c of step.changes) {
        if (c.before?.state.name !== 'create:belt' || seen.has(gridKey(c.pos))) continue;
        const b = world.blockAt(translate(c.pos, this.frame.shift))!;
        for (const part of beltLine(bp, b, (p) => world.blockAt(p))) {
          const key = gridKey(delta(part.pos, this.frame.shift));
          if (!changes.has(key)) throw Error('请完整框选传送带，或左键拆除整条后再修改。');
          seen.add(key);
        }
      }
    }
    const read = (pos: Vec) => {
      const k = gridKey(pos),
        v = changes.get(k);
      return v ? v.after : this.cells.get(k);
    };
    const write = (pos: Vec, after?: Cell) => {
      const k = gridKey(pos),
        prior = changes.get(k);
      if (prior) {
        if (after) step.touched.add(after.state.name);
        prior.after = after;
        return;
      }
      const before = this.cells.get(k);
      if (configured(before) && !after) {
        step.configured++;
        step.lost++;
      }
      if (before) step.touched.add(before.state.name);
      if (after) step.touched.add(after.state.name);
      changes.set(k, { pos, before, after });
    };
    if (this.bindings) disconnectWheels(step.changes, read, write, this.bindings.chain);
    assemble(step.changes, read, write, this.profiles, this.frame.shift, this.ground);
    if (this.bindings) {
      const count = disconnectedPorts(
        step.changes,
        this.cells.values(),
        (pos) => this.cells.get(gridKey(pos)),
        read,
        this.bindings
      );
      if (count) step.disconnectedPorts = count;
    }
    step.adjacent = changes.size - step.changes.length;
    step.changes = [...changes.values()];
    let total = this.cells.size;
    for (const c of step.changes) total += Number(!!c.after) - Number(!!c.before);
    if (total > limit) throw Error('修改后超过 20 万个方块条目。');
    return step;
  }
  planBinding(
    title: string,
    pos: Vec,
    state: State,
    targets: BindingPoint[],
    legacy: boolean,
    replace = false
  ) {
    const table = this.bindings;
    if (!table?.devices[state.name]) throw Error('请重新选择绑定工具。');
    const item = { pos, state, nbt: placedBinding(state.name, pos, targets, table, legacy) };
    const first = targets[0];
    if (first?.kind !== 'storage' || first.frequency) return this.planCells(title, [item], replace);
    const at = (p: Vec) => this.cells.get(gridKey(delta(p, this.frame.shift)));
    const source = at(first.pos),
      before = at(pos);
    if (!source) throw Error('仓储设备已移除，请重新选点。');
    if (!replace && before && !empty(before.state)) throw Error('目标已有方块，请移到空处。');
    const updated = initializeNetwork({ ...source, pos: first.pos }, first.slot, item, table);
    const step = this.planCells(title, [item, updated], true);
    if (configured(source)) step.lost--;
    return step;
  }
  planChain(from: Vec, to: Vec, legacy: boolean) {
    if (!this.bindings) throw Error('当前实例没有链轮目标。');
    const at = (pos: Vec) => {
      const cell = this.cells.get(gridKey(delta(pos, this.frame.shift)));
      if (!cell) throw Error('链轮已经移除，请重新选择。');
      return { ...cell, pos };
    };
    const step = this.planCells(
      '连接锁链传动轮',
      connectWheels(at(from), at(to), this.bindings, legacy),
      true
    );
    // Both updates only append to the existing connections. Neither replaces a configured device.
    step.lost = 0;
    return step;
  }
  // Explicit positions for belts and clipboard operations. Occupied cells are never
  // replaced implicitly. These writes use display coordinates until staged here.
  planCells(title: string, items: Cell[], replace = false, glue: Region[] = [], resizing = false): Step {
    const { shift, size } = this.frame;
    const step: Step = {
      title,
      changes: [],
      shift: [...shift],
      size: [...size],
      configured: 0,
      lost: 0,
      touched: new Set(),
    };
    const seen = new Set<string | number>();
    if (items.length > limit) throw Error('一次最多放置 20 万格。');
    for (const item of items) {
      checkBox({ min: item.pos, size: [1, 1, 1] });
      const pos = delta(item.pos, shift),
        key = gridKey(pos);
      if (seen.has(key)) throw Error('目标位置重叠。');
      seen.add(key);
      const before = this.cells.get(key);
      if (before && !empty(before.state) && !replace)
        throw Error('目标已有方块（' + item.pos.join(' / ') + '），请移到空处或选择覆盖。');
      if (configured(before)) {
        step.configured++;
        if (!(resizing && before?.state.name === 'create:belt' && item.state.name === 'create:belt'))
          step.lost++;
      }
      if (before) step.touched.add(before.state.name);
      step.touched.add(item.state.name);
      step.changes.push({ pos, before, after: isAir(item.state) ? undefined : { ...item, pos } });
      for (const i of axes) {
        const max = Math.max(step.size[i] - step.shift[i], pos[i] + 1);
        step.shift[i] = Math.max(step.shift[i], -pos[i]);
        step.size[i] = max + step.shift[i];
        if (step.size[i] > spanLimit) throw Error('扩建后单轴超过 4096 格。');
      }
    }
    if (glue.length) {
      const before = this.adhesive,
        after = before.slice();
      const key = (g: GlueRegion) => g.min.join() + ':' + g.max.join();
      const seen = new Set(before.map(key));
      let id = before.reduce((n, g) => Math.min(n, g.entityIndex), 0);
      for (const box of glue) {
        checkBox(box);
        const min = delta(box.min, shift),
          max = translate(min, box.size);
        const region = { min, max, entityIndex: --id };
        if (seen.has(key(region))) continue;
        seen.add(key(region));
        for (const i of axes) {
          const end = Math.max(step.size[i] - step.shift[i], max[i]);
          step.shift[i] = Math.max(step.shift[i], -min[i]);
          step.size[i] = end + step.shift[i];
          if (step.size[i] > spanLimit) throw Error('扩建后单轴超过 4096 格。');
        }
        after.push(region);
      }
      if (after.length !== before.length) step.adhesive = { before, after };
    }
    return this.finish(step);
  }
  glue(box: Region, remove: boolean): Step {
    checkBox(box);
    const { shift, size } = this.frame,
      min = delta(box.min, shift),
      max = translate(min, box.size);
    if (!remove && axes.some((i) => box.min[i] < 0 || box.min[i] + box.size[i] > size[i]))
      throw Error('请将粘合范围放在蓝图内。');
    const before = this.adhesive,
      after = remove
        ? before.filter((g) => !axes.every((i) => min[i] < g.max[i] && max[i] > g.min[i]))
        : [...before, { min, max, entityIndex: before.reduce((n, g) => Math.min(n, g.entityIndex), 0) - 1 }];
    if (remove && before.length === after.length) throw Error('选区没有碰到强力胶。');
    if (!remove && before.some((g) => axes.every((i) => g.min[i] === min[i] && g.max[i] === max[i])))
      throw Error('此范围已粘合。');
    return {
      title: remove ? '移除相交强力胶' : '添加强力胶',
      changes: [],
      adhesive: { before, after },
      size: [...size],
      shift: [...shift],
      configured: 0,
      lost: 0,
      touched: new Set(),
    };
  }
  private apply(step: Step, forward: boolean) {
    if (step.adhesive) this.adhesive = forward ? step.adhesive.after : step.adhesive.before;
    for (const change of step.changes) {
      const key = gridKey(change.pos),
        cell = forward ? change.after : change.before;
      if (cell) this.cells.set(key, cell);
      else this.cells.delete(key);
    }
  }
  /** Commit the history pointer only after the new scene has actually loaded. */
  async run(target: number | Step, draw: (bp: Blueprint, offset: Vec) => Promise<void>) {
    const add = typeof target === 'number' ? undefined : target;
    const dest = typeof target === 'number' ? target : this.cursor + 1;
    if ((add && !add.changes.length && !add.adhesive) || dest === this.cursor) return false;
    if (!Number.isInteger(dest) || dest < 0 || (!add && dest > this.steps.length))
      throw Error('无效的历史位置。');
    const path = add ? [add] : this.steps.slice(Math.min(dest, this.cursor), Math.max(dest, this.cursor));
    const forward = dest > this.cursor;
    if (!forward) path.reverse();
    const frame = add ?? this.steps[dest - 1] ?? { shift: zero(), size: this.base.size };
    for (const step of path) this.apply(step, forward);
    try {
      await draw(this.materialize(frame), delta(frame.shift, this.frame.shift));
    } catch (error) {
      for (const step of path.reverse()) this.apply(step, !forward);
      throw error;
    }
    if (add) this.steps.splice(this.cursor, Infinity, add);
    this.cursor = dest;
    return true;
  }
  private materialize({ shift, size }: Frame): Blueprint {
    const palette = this.base.palette.slice(),
      blocks: Block[] = [];
    const indexes = new Map(palette.map((s, i) => [keyOf(s), i]));
    const ids = new Map(palette.map((s, i) => [s, i]));
    const moved = shift.some(Boolean);
    function put(cell: Cell) {
      let state = ids.get(cell.state);
      if (state === undefined) {
        const key = keyOf(cell.state);
        state = indexes.get(key) ?? palette.length;
        if (state === palette.length) {
          indexes.set(key, state);
          palette.push(cell.state);
        }
        ids.set(cell.state, state);
      }
      const b: Block = { pos: moved ? translate(cell.pos, shift) : cell.pos, state };
      if (cell.nbt) b.nbt = cell.nbt;
      blocks.push(b);
    }
    // Keep file order for the original blocks, including those restored by undo.
    for (const key of this.initial.keys()) {
      const cell = this.cells.get(key);
      if (cell) put(cell);
    }
    for (const [key, cell] of this.cells) if (!this.initial.has(key)) put(cell);
    const bp = {
      ...this.base,
      glue: this.adhesive,
      entities: this.base.entities + this.adhesive.length - (this.base.glue?.length ?? 0),
    };
    return { ...bp, ...shiftedEntities(bp, shift), size: [...size], palette, blocks };
  }
}
