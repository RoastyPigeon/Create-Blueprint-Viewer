import { isAir, type Blueprint, type Block } from '../blueprint.ts';

// At a boundary, a half-space cut and a single slice retain the same layer.
export function isolatesLayer(mode: string | undefined, layer: number, last: number) {
  return mode === 'single' || (mode === 'below' && layer === 0) || (mode === 'above' && layer === last);
}

export type Requirement = [label: string, satisfied: () => boolean, help?: string | (() => string)];
export type Goal = {
  goal: string;
  hint: string;
  criteria: Requirement[];
  followup?: Goal;
  question?: { label: string; set: (value: number) => void };
};
export function objective(
  goal: string,
  checks: Requirement[] | (() => boolean),
  hint: string,
  followup?: Goal
): Goal {
  return { goal, criteria: typeof checks === 'function' ? [[goal, checks]] : checks, hint, followup };
}
export function inspectGoal(task: Goal) {
  const flags = task.criteria.map(([, pass]) => pass());
  const first = flags.indexOf(false);
  const help = task.criteria[first]?.[2] ?? task.hint;
  return { flags, pass: first === -1, help: typeof help === 'function' ? help() : help };
}
// Use applied commands, not polling time or a translated history title. Positions in
// the edit log are relative to the original scene, including after a negative expansion.
export function walkFloorProgress(
  bp: Blueprint | undefined,
  shift: Readonly<Block['pos']>,
  steps: readonly Pick<import('../edit/history.ts').Step, 'input' | 'changes'>[]
) {
  const floor = new Set<string>();
  if (bp)
    for (const {
      pos: [x, y, z],
      state,
    } of bp.blocks) {
      if (y === shift[1] && bp.palette[state].name === 'minecraft:stone') {
        floor.add([x - shift[0], z - shift[2]].join());
      }
    }
  const owner = new Map<string, number>();
  for (const [i, step] of steps.entries()) {
    for (const {
      pos: [x, y, z],
      before,
      after,
    } of step.changes) {
      if (y !== 1) continue;
      const key = [x, z].join();
      if (!floor.has(key)) continue;
      if (!after || isAir(after.state)) owner.delete(key);
      else if (!before || isAir(before.state)) owner.set(key, i);
      else if (before.state.name !== after.state.name) owner.delete(key);
    }
  }
  let single = false,
    batch = false;
  const groups = new Set<number>();
  for (const i of owner.values()) {
    if (steps[i].input === 'walk-single') single = true;
    if (steps[i].input === 'walk-region') {
      if (groups.has(i)) batch = true;
      groups.add(i);
    }
  }
  return { single, batch };
}

// Check the original layout in lesson coordinates. For the edit checklist, the
// destination is evaluated separately, even when empty or filled incorrectly.
export function builtAs(
  bp: Blueprint | undefined,
  target: 'original' | 'preserved' | 'copy' | 'batch',
  shift: Readonly<Block['pos']> = [0, 0, 0]
) {
  if (!bp) return false;
  const copies = target === 'copy' ? 3 : 0;
  const map = new Map(bp.blocks.map((b) => [b.pos.map((v, i) => v - shift[i]).join(), bp.palette[b.state]]));
  if (target === 'preserved') map.delete('2,1,1');
  if (map.size !== 14 + 4 * copies) return false;
  const stone = 'minecraft:stone',
    casing = 'create:andesite_casing';
  for (let x = 0; x < 4; x++)
    for (let z = 0; z < 3; z++)
      if (map.get([x, 0, z].join())?.name !== (target === 'batch' ? casing : stone)) return false;
  if (map.get('1,1,0')?.name !== casing) return false;
  for (let i = 0; i <= copies; i++) {
    const rod = map.get([0, 2 * i + 1, 0].join());
    if (rod?.name !== 'create:shaft' || rod.properties.axis !== 'z') return false;
    if (i) for (let z = 0; z < 3; z++) if (map.get([0, 2 * i, z].join())?.name !== stone) return false;
  }
  return true;
}
