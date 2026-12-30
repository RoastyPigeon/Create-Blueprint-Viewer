import type { Block, State } from './blueprint.ts';
import type { Tag } from './nbt.ts';

// Only a presentation/recipe projection. Keep the original for export, history, links,
// capability discovery and the raw data inspector. Never descend into filter item stacks.
const cargo = new Set([
  'Items',
  'Inventory',
  'InputItems',
  'OutputItems',
  'HeldItem',
  'HeldBox',
  'InsertedBox',
  'GroupedItems',
  'InputTanks',
  'OutputTanks',
  'TankContent',
  'Tanks',
  'LootTable',
  'LootTableSeed',
]);
export function placedBlock(s: State, b: Block): Block {
  if (b.nbt?.type !== 10 || /^create:creative_/.test(s.name)) return b;
  const raw = b.nbt.value as Record<string, Tag>;
  const omit = (key: string) =>
    cargo.has(key) && !(key === 'Items' && s.name === 'create:redstone_requester');
  if (!Object.keys(raw).some(omit)) return b;
  return {
    ...b,
    nbt: { ...b.nbt, value: Object.fromEntries(Object.entries(raw).filter(([key]) => !omit(key))) },
  };
}
