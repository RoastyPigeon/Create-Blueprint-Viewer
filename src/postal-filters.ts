import { isFilteredPassage } from './block-families.ts';
import { readFilter, type SavedFilter } from './machine-config.ts';
import { sidedFilters } from './machine-filter-slots.ts';
import { defaultPackageId } from './package-tags.ts';
import { matchAddress } from './postal-address.ts';

// The address is known; the package's style, contents and attributes usually aren't.
// Keep that distinction even for a negated or nested filter.
export type Acceptance = 'yes' | 'no' | 'unknown';

export function acceptsPackage(
  filter: SavedFilter,
  address: string,
  isPackage = defaultPackageId
): Acceptance {
  switch (filter.kind) {
    case 'empty':
      return 'yes';
    case 'package':
      return matchAddress(address, filter.address ?? '') ? 'yes' : 'no';
    case 'item':
      return isPackage(filter.items[0].id) ? 'unknown' : 'no';
    case 'list': {
      const results = filter.items.map((item) =>
        item.nested ? acceptsPackage(item.nested, address, isPackage) : isPackage(item.id) ? 'unknown' : 'no'
      );
      if (results.includes('yes')) return filter.blacklist ? 'no' : 'yes';
      if (results.includes('unknown') || filter.note) return 'unknown';
      return filter.blacklist ? 'yes' : 'no';
    }
    default:
      return 'unknown';
  }
}

export interface PackageGate {
  side?: string;
  filter: SavedFilter;
  // Empty string is the blank-address filter. No entries means no address test.
  rules: { address: string; deny: boolean }[];
}
function addresses(filter: SavedFilter, deny = false): PackageGate['rules'] {
  if (filter.kind === 'package') return [{ address: filter.address ?? '', deny }];
  if (filter.kind !== 'list') return [];
  return filter.items.flatMap((item) =>
    item.nested ? addresses(item.nested, deny !== !!filter.blacklist) : []
  );
}
export function packageGates(id: string, data: Record<string, unknown>): PackageGate[] {
  const gate = (raw: unknown, side?: string): PackageGate => {
    const filter = readFilter(raw);
    return { side, filter, rules: addresses(filter) };
  };
  if (id === 'create:brass_tunnel') return sidedFilters(data).map((f) => gate(f.data.Filter, f.side));
  return isFilteredPassage(id) && data.Filter ? [gate(data.Filter)] : [];
}
