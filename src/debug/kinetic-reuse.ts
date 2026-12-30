import type { Blueprint, Block } from '../blueprint.ts';
import type { KineticNode, KineticGroup } from '../kinetic-networks.ts';
import { offset } from '../neighborhood.ts';

export interface PreviousDrive {
  palette: Blueprint['palette'];
  groups: KineticGroup[];
  shift: Block['pos'];
}

/** Keep intact shaft/gear components outside the edit's contact area. All possible
 * local couplings are within one cell in each axis. Chain conveyors can reach
 * further, so that case deliberately falls back to a full connection pass. */
export function reuseDrives(
  previous: PreviousDrive,
  bp: Blueprint,
  at: Map<number, KineticNode>,
  key: (p: Block['pos']) => number
) {
  const reuse = new Map<KineticNode, KineticNode[]>();
  const owner = new Map<number, KineticGroup>();
  const affected = new Set<KineticGroup>();
  const changed: Block['pos'][] = [];
  const remap = new Map<KineticNode, KineticNode>();
  const fresh = new Set(at.values());
  for (const node of fresh) if (node.ports.conveyor) return reuse;
  for (const group of previous.groups)
    for (const old of group.nodes) {
      if (old.ports.conveyor) return reuse;
      const pos = offset(old.block.pos, previous.shift),
        id = key(pos),
        node = at.get(id);
      owner.set(id, group);
      if (node) fresh.delete(node);
      const before = old.effectiveState ?? previous.palette[old.block.state];
      if (
        !node ||
        node.block.nbt !== old.block.nbt ||
        before !== (node.effectiveState ?? bp.palette[node.block.state])
      ) {
        changed.push(pos);
        affected.add(group);
      } else remap.set(old, node);
    }
  for (const node of fresh) changed.push(node.block.pos);
  if (changed.length * 8 > at.size) return reuse;
  for (const [x, y, z] of changed)
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (let k = z - 1; k <= z + 1; k++) {
          const group = owner.get(key([i, j, k]));
          if (group) affected.add(group);
        }
  for (const group of previous.groups) {
    if (affected.has(group)) continue;
    const nodes = group.nodes.map((n) => remap.get(n)!);
    for (const [i, node] of nodes.entries()) {
      node.neighbors = group.nodes[i].neighbors.map((n) => remap.get(n)!);
      reuse.set(node, nodes);
    }
  }
  return reuse;
}
