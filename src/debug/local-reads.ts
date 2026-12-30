import type { Block, Blueprint, State } from '../blueprint.ts';
import { gridKey } from '../neighborhood.ts';

type Pos = Block['pos'];
type Key = ReturnType<typeof gridKey>;
interface Read {
  pos: Pos;
  state?: State;
  nbt?: Block['nbt'];
  input?: string;
}
interface Entry<T> {
  reads: Map<Key, Read>;
  outputs: T[];
}

/** One source's local decisions, never connected components or simulated values.
 * Edits replace states and NBT rather than mutating them. Keep positions, including
 * misses, so inserting into a previously empty cell invalidates all its readers.
 * Each pass owns a fresh map, so deleted sources and obsolete reads fall out.
 */
export class LocalReads<T> {
  private entries = new Map<Key, Entry<T>>();
  private scope: unknown;
  hits = 0;
  misses = 0;
  begin(bp: Blueprint, lookup: (p: Pos) => Block | undefined, input?: (b: Block) => string, scope?: unknown) {
    const previous = this.scope === scope ? this.entries : undefined;
    this.scope = scope;
    const entries = (this.entries = new Map<Key, Entry<T>>());
    this.hits = this.misses = 0;
    // Bound memory on dense blueprints. Entries beyond the limit run uncached.
    let budget = 180000,
      activeKey: Key | undefined;
    let active: Entry<T> | undefined;
    const read = (pos: Pos) => {
      const b = lookup(pos);
      if (active) {
        const key = gridKey(pos);
        if (!active.reads.has(key)) {
          if (--budget < 0) {
            if (activeKey !== undefined) entries.delete(activeKey);
            active = undefined;
            return b;
          }
          active.reads.set(
            key,
            b ? { pos, state: bp.palette[b.state], nbt: b.nbt, input: input?.(b) } : { pos }
          );
        }
      }
      return b;
    };
    function valid(entry: Entry<T>) {
      for (const r of entry.reads.values()) {
        const b = lookup(r.pos);
        if (!b ? !!r.state : bp.palette[b.state] !== r.state || b.nbt !== r.nbt || input?.(b) !== r.input)
          return false;
      }
      return true;
    }
    return {
      read,
      start: (source: Block) => {
        active = undefined;
        const key = gridKey(source.pos),
          prior = previous?.get(key);
        if (budget <= 0) return;
        activeKey = key;
        if (prior && prior.reads.size <= budget && valid(prior)) {
          budget -= prior.reads.size;
          this.hits++;
          entries.set(key, prior);
          return prior.outputs;
        }
        this.misses++;
        active = { reads: new Map(), outputs: [] };
        entries.set(key, active);
        read(source.pos);
      },
      record: (value: T) => active?.outputs.push(value),
      stop: () => {
        active = undefined;
      },
    };
  }
}
