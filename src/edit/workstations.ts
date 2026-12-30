import type { Cell, Change } from './history.ts';
import type { Vec } from './region.ts';
import { compound, int } from './tags.ts';
import { isAir } from '../blueprint.ts';
import { tunnel } from '../containers.ts';
import { isFunnel, isBeltFunnel } from '../block-families.ts';
import { basinFacing, outletSides, receivesFromSide } from '../basin-outlet.ts';
import { directions, opposite, offset, gridKey, axisOf, sides } from '../neighborhood.ts';
import { support, onTransport } from './placement-rules.ts';
import type { Tag } from '../nbt.ts';
type Read = (pos: Vec) => Cell | undefined;
type Write = (pos: Vec, b?: Cell) => void;
const fields = (b: Cell) => (b.nbt?.type === 10 ? (b.nbt.value as Record<string, Tag>) : {});
const horizontal = ['north', 'south', 'west', 'east'];
const list = (sides: string[]): Tag => ({
  type: 9,
  listType: 3,
  value: sides.map((d) => int(horizontal.indexOf(d) + 2)),
});

// Recreate the openings and hanging strips independently. A joined end is
// still a port, but Create omits the curtain between consecutive tunnels.
function updateTunnel(b: Cell, read: Read, write: Write) {
  const belt = read(offset(b.pos, directions.down));
  if (belt?.state.name !== 'create:belt' || belt.state.properties.slope !== 'horizontal') return;
  const state = onTransport(b.state, belt.state);
  const data = fields(belt);
  if (!data.Casing || data.Casing.value === 'NONE' || belt.state.properties.casing !== 'true') {
    const Casing: Tag =
      data.Casing && data.Casing.value !== 'NONE'
        ? data.Casing
        : { type: 8, value: b.state.name === 'create:brass_tunnel' ? 'BRASS' : 'ANDESITE' };
    write(belt.pos, {
      ...belt,
      state: { ...belt.state, properties: { ...belt.state.properties, casing: 'true' } },
      nbt: compound(belt.state.name, { ...data, Casing }),
    });
  }
  const x = state.properties.axis === 'x',
    along = x ? 'east' : 'south',
    left = x ? 'south' : 'west';
  const connected = (d: string) => {
    const neighbor = read(offset(b.pos, directions[d]))?.state;
    if (neighbor && tunnel(neighbor.name)) return 'tunnel';
    if (
      neighbor &&
      isBeltFunnel(neighbor.name) &&
      neighbor.properties.shape === 'extended' &&
      neighbor.properties.facing === opposite[d]
    )
      return 'extended';
  };
  const active = [along, opposite[along]];
  for (const d of [left, opposite[left]])
    if (receivesFromSide(read(offset(belt.pos, directions[d])), d, true)) active.push(d);
  const ends = active.slice(0, 2).map(connected);
  const window = ends.every(Boolean) && ends.includes('tunnel');
  const shape =
    active.length === 4
      ? 'cross'
      : active.length === 3
        ? active[2] === left
          ? 't_left'
          : 't_right'
        : window
          ? state.properties.shape === 'closed'
            ? 'closed'
            : 'window'
          : 'straight';
  const flaps = active.filter((d) => !connected(d));
  const nbt = compound(state.name, { ...fields(b), Sides: list(active), Flaps: list(flaps) });
  write(b.pos, { ...b, state: { ...state, properties: { ...state.properties, shape } }, nbt });
}

// The steam engine reaches two blocks, including floor and ceiling mounts.
// Recheck every possible engine so detaching one does not disconnect another.
const engine = 'create:steam_engine',
  shaft = 'create:shaft',
  powered = 'create:powered_shaft';
const two = (pos: Vec, d: string) =>
  offset(
    pos,
    directions[d].map((n) => n * 2)
  );
function updateCranks(changes: Change[], read: Read, write: Write) {
  const shafts = new Map<number | string, Vec>();
  for (const c of changes)
    for (const item of [c.before, c.after]) {
      if (!item) continue;
      const s = item.state;
      let pos: Vec | undefined;
      if (s.name === shaft || s.name === powered) pos = c.pos;
      if (s.name === engine) {
        const back = support(s);
        if (back) pos = two(c.pos, opposite[back]);
      }
      if (pos) shafts.set(gridKey(pos), pos);
    }
  for (const pos of shafts.values()) {
    const cell = read(pos);
    if (!cell || ![shaft, powered].includes(cell.state.name)) continue;
    const active = sides.some((d) => {
      if (axisOf(d) === cell.state.properties.axis) return false;
      const s = read(two(pos, d))?.state;
      return s?.name === engine && support(s) === d;
    });
    const name = active ? powered : shaft;
    if (cell.state.name !== name) write(pos, { pos, state: { ...cell.state, name } });
  }
}
// CrushingWheelBlock.updateControllers creates a normally invisible block.
// With no live speeds the new pair has no verified rotation or output direction.
function updateCrusherGaps(changes: Change[], read: Read, write: Write) {
  const candidates = new Map<number | string, Vec>();
  const wheel = 'create:crushing_wheel',
    gap = 'create:crushing_wheel_controller';
  const add = (p: Vec) => candidates.set(gridKey(p), p);
  for (const c of changes) {
    if (c.before?.state.name === wheel || c.after?.state.name === wheel) {
      for (const d of sides) add(offset(c.pos, directions[d]));
    }
    if (c.after?.state.name === gap || c.before?.state.name === gap || !c.after) add(c.pos);
  }
  for (const pos of candidates.values()) {
    const current = read(pos)?.state;
    if (current && current.name !== gap && (!isAir(current) || current.name === 'minecraft:structure_void'))
      continue;
    const pair = ['up', 'east', 'south'].some((d) => {
      const a = read(offset(pos, directions[d]))?.state;
      if (a?.name !== wheel || !a.properties.axis || a.properties.axis === axisOf(d)) return false;
      const b = read(offset(pos, directions[opposite[d]]))?.state;
      return b?.name === wheel && a.properties.axis === b.properties.axis;
    });
    if (pair && current?.name !== gap)
      write(pos, { pos, state: { name: gap, properties: { facing: 'down', valid: 'false' } } });
    if (!pair && current?.name === gap) write(pos);
  }
}
// Resolve neighbors from the staged world. An edit to a belt can change a
// funnel above, then the flap or outlet next to that funnel in the same step.
export function updateWorkstations(changes: Change[], read: Read, write: Write) {
  updateCranks(changes, read, write);
  updateCrusherGaps(changes, read, write);
  const candidates = new Map<number | string, Vec>();
  function consider(pos: Vec) {
    const s = read(pos)?.state;
    if (s && (s.name === 'create:basin' || tunnel(s.name))) candidates.set(gridKey(pos), pos);
  }
  for (const { pos } of changes) {
    for (const at of [pos, offset(pos, directions.up)]) {
      const cell = read(at);
      if (cell && isFunnel(cell.state.name)) {
        const state = onTransport(cell.state, read(offset(at, directions.down))?.state);
        if (state !== cell.state) write(at, { ...cell, state });
      }
      consider(at);
      for (const d of outletSides) consider(offset(at, directions[d]));
    }
  }
  for (const pos of candidates.values()) {
    const b = read(pos);
    if (!b) continue;
    if (tunnel(b.state.name)) updateTunnel(b, read, write);
    else {
      const facing = basinFacing(pos, b.nbt, read);
      if (b.state.properties.facing !== facing)
        write(pos, { ...b, state: { ...b.state, properties: { ...b.state.properties, facing } } });
    }
  }
}
