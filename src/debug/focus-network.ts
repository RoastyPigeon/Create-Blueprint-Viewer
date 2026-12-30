import type { Block, Blueprint } from '../blueprint.ts';
import { ITEMS, PACKAGES } from '../cargo-kinds.ts';
import type { KineticMode, KineticOverlay } from '../kinetic-overlay.ts';

// A deliberate jump to a diagnostic must reveal the route it describes. Keep
// compatible filters and leave every unrelated group in its previous state.
export function revealNetwork(
  overlay: KineticOverlay,
  bp: Blueprint,
  mode: KineticMode,
  blocks: readonly Block[]
) {
  if (mode === 'transport') {
    const route = overlay.ensureTransport(bp);
    let kinds = 0;
    for (const b of blocks) {
      const index = route.byBlock.get(b);
      if (index === undefined) continue;
      overlay.hiddenNetworks.transport.delete(index + 1);
      kinds |= route.cargo.blocks.get(b) ?? ITEMS;
    }
    if (!kinds || overlay.transportLayer === 'all') return;
    overlay.transportLayer = kinds === ITEMS ? 'items' : kinds === PACKAGES ? 'packages' : 'all';
  } else if (mode === 'redstone') {
    const graph = overlay.ensureRedstone(bp);
    for (const b of blocks) {
      const index = graph.byBlock.get(graph.headToBase.get(b) ?? b);
      if (index !== undefined) overlay.hiddenNetworks.redstone.delete(index + 1);
    }
  } else if (mode === 'power') {
    overlay.ensureNetworks(bp);
    for (const b of blocks) {
      const group = overlay.data?.byBlock.get(b);
      if (group) overlay.hiddenNetworks.power.delete(group.index);
    }
  }
}
