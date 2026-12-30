import type { Block, Blueprint } from '../blueprint.ts';
import { directions, offset, opposite } from '../neighborhood.ts';

// GantryShaftBlock.neighborChanged propagates the operating mode, not a redstone signal.
// A reversed rod still transmits shaft rotation but starts a separate control section.
export function gantryModes(
  bp: Blueprint,
  moving?: ReadonlySet<Block>,
  switched?: ReadonlyMap<Block, boolean>,
  inputs?: ReadonlyMap<Block, number>,
  scope: 'all' | 'changed' = 'all'
) {
  const modes = new Map<Block, boolean>();
  if (!bp.palette.some((s) => s.name === 'create:gantry_shaft')) return modes;
  const pending = new Map<string, Block>();
  const state = (b: Block) => bp.palette[b.state];
  for (const b of bp.blocks)
    if (state(b).name === 'create:gantry_shaft' && !moving?.has(b)) pending.set(b.pos.join(), b);
  for (const [key, origin] of pending) {
    const { facing } = state(origin).properties;
    if (!directions[facing]) continue;
    pending.delete(key);
    const row = [origin];
    for (const step of [directions[facing], directions[opposite[facing]]]) {
      let next = pending.get(offset(origin.pos, step).join());
      while (next && state(next).properties.facing === facing) {
        row.push(next);
        pending.delete(next.pos.join());
        next = pending.get(offset(next.pos, step).join());
      }
    }
    // Saved POWERED is replicated down the row. Once a switch changes, only real
    // inputs count, including unchanged signals on other rods in this section.
    const changed = row.some((b) => switched?.has(b));
    if (!changed && scope === 'changed') continue;
    const on = changed
      ? row.some((b) => switched?.get(b) ?? (inputs?.get(b) ?? 0) > 0)
      : row.some((b) => state(b).properties.powered === 'true');
    for (const b of row) modes.set(b, on);
  }
  return modes;
}
