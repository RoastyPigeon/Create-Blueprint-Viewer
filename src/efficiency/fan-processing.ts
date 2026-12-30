import type { Block, State } from '../blueprint.ts';
import type { Box } from '../collision-boxes.ts';
import { fanCollisionBoxes } from '../fan-obstacles.ts';
import { fanProcessAt, type FanAirflow, type FanProcess } from '../fan-airflow.ts';
import { directions, gridKey } from '../neighborhood.ts';
import { carriesTransportedItems } from '../block-families.ts';

type Pos = Block['pos'];
type Current = { block: Block; air: FanAirflow };
type Cell = { pos: Pos; flows: Current[] };
export interface FanSite {
  pos: Pos;
  kind: 'drop' | 'handler';
  medium: FanProcess;
  fans: Block[];
  mixed: boolean;
  straddles: boolean;
}

// FanProcessing (6.0.8 / 6.0.10). A fresh entity decrements on first contact.
// A transported stack first initializes, then checks the PRE-decrement value against zero.
export function fanTicks(items: number, currents: number, kind: FanSite['kind']) {
  const calls = 150 * Math.ceil(items / 16) + (kind === 'drop' ? 1 : 3);
  return Math.ceil(calls / currents);
}
export function fanTiers(currents: number, kind: FanSite['kind']) {
  return [1, 2, 3, 4].map((k) => ({
    items: (k - 1) * 16 + 1 + '–' + k * 16,
    ticks: fanTicks(k * 16, currents, kind),
  }));
}

// Segment boundaries belong to the segment encountered first along the air's direction.
function typeAt(air: FanAirflow, d: number) {
  if (d < 0 || d > air.length) return;
  return air.segments.find((s) => s.from <= d && d <= s.to)?.process;
}
function centeredTop(boxes?: Box[]) {
  let top = 0;
  for (const [x, , z, u, y, w] of boxes ?? [])
    if (x < 0.625 && u > 0.375 && z < 0.625 && w > 0.375) top = Math.max(top, y);
  return top;
}

/** Index actual overlaps, independent of camera, slice, visibility filters and machine grouping.
 * A site is a conditional estimate for ONE stationary stack. Never sum distinct sites. */
export function indexFanSites(
  currents: Iterable<Current>,
  at: (p: Pos) => State | undefined,
  boxes?: (s: State) => Box[] | undefined
) {
  const cells = new Map<ReturnType<typeof gridKey>, Cell>();
  const sites = new Map<Block, FanSite[]>();
  for (const current of currents) {
    const { block, air } = current;
    if (!air.segments.some((s) => s.process)) continue;
    const dir = directions[air.side];
    for (let i = 1; i <= Math.ceil(air.length); i++) {
      const pos = block.pos.map((v, k) => v + dir[k] * i) as Pos;
      if (!at(pos)) continue;
      const key = gridKey(pos);
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { pos, flows: [] }));
      cell.flows.push(current);
      if (!dir[1]) {
        const below: Pos = [pos[0], pos[1] - 1, pos[2]],
          base = gridKey(below);
        if (!cells.has(base) && carriesTransportedItems(at(below)))
          cells.set(base, { pos: below, flows: [] });
      }
    }
  }
  function record(pos: Pos, kind: FanSite['kind'], groups: Map<FanProcess, Set<Block>>, straddles = false) {
    for (const [medium, group] of groups) {
      const site: FanSite = { pos, kind, medium, straddles, mixed: groups.size > 1, fans: [...group] };
      for (const fan of group) {
        let list = sites.get(fan);
        if (!list) sites.set(fan, (list = []));
        list.push(site);
      }
    }
  }
  for (const { pos, flows } of cells.values()) {
    const [x, y, z] = pos,
      state = at(pos)!;
    const above: Pos = [x, y + 1, z],
      below: Pos = [x, y - 1, z];
    const upper = cells.get(gridKey(above))?.flows ?? [];
    const groups = new Map<FanProcess, Set<Block>>();
    const add = (b: Block, m?: FanProcess) => {
      if (!m) return;
      let group = groups.get(m);
      if (!group) groups.set(m, (group = new Set()));
      group.add(b);
    };
    // AirCurrent.findAffectedHandlers checks the cell and (horizontal air only) the cell below.
    if (carriesTransportedItems(state)) {
      const consider = ({ block, air }: Current, higher: boolean) => {
        const dir = directions[air.side];
        if (higher && dir[1]) return;
        const axis = dir.findIndex((v) => v !== 0);
        const d = (pos[axis] - block.pos[axis]) * dir[axis] - 1;
        add(block, fanProcessAt(state) ?? typeAt(air, d));
      };
      for (const c of flows) consider(c, false);
      for (const c of upper) consider(c, true);
      record(pos, 'handler', groups);
      continue;
    }
    if (carriesTransportedItems(at(below))) continue;
    // Sample a centered 1/4-block item. A partial support can lift the same entity
    // through the cell ceiling. Contact with the next layer must have positive volume.
    const height = state.name === 'minecraft:air' ? 0 : centeredTop(fanCollisionBoxes(state, boxes));
    if (height >= 1) continue;
    const crosses = height > 0.75;
    if (crosses) {
      const ceiling = at(above);
      if (
        ceiling &&
        ceiling.name !== 'minecraft:air' &&
        fanCollisionBoxes(ceiling, boxes)?.some(
          ([a, b, c, d, , f]) => a < 0.625 && d > 0.375 && c < 0.625 && f > 0.375 && b < height - 0.75
        )
      )
        continue;
    }
    const point = [x + 0.5, y + height, z + 0.5];
    function hit({ block, air }: Current) {
      const dir = directions[air.side],
        axis = dir.findIndex((v) => v !== 0);
      const d = (point[axis] - block.pos[axis] - 0.5) * dir[axis] - 0.5;
      add(block, typeAt(air, d));
    }
    for (const c of flows) hit(c);
    if (crosses) for (const c of upper) hit(c);
    record(pos, 'drop', groups, crosses);
  }
  // A carrier or a supported item is a more useful example than an empty air cell at the same count.
  for (const list of sites.values())
    list.sort(
      (a, b) =>
        Number(a.mixed) - Number(b.mixed) ||
        b.fans.length - a.fans.length ||
        Number(b.kind === 'handler') - Number(a.kind === 'handler') ||
        Number(b.straddles) - Number(a.straddles) ||
        a.pos[1] - b.pos[1] ||
        a.pos[0] - b.pos[0] ||
        a.pos[2] - b.pos[2]
    );
  return sites;
}
