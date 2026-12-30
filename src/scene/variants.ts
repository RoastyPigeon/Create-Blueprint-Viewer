import { visible, type Slice, type Block, type Blueprint, type State } from '../blueprint.ts';
import { Neighborhood } from '../neighborhood.ts';
import { renderKey } from '../model-parts.ts';
function identity(state: State) {
  return state.name + JSON.stringify(state.properties);
}

/** Cache only the current cut. Preview changes need not rescan the blueprint to find exposed faces. */
export class SceneVariants {
  private base?: { shown: Neighborhood; keys: Map<Block, string> };
  private swaps = new Map<Block, State>();
  private timer?: ReturnType<typeof setTimeout>;
  private version = 0;
  private cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.version++;
  }
  clear() {
    this.cancel();
    this.base = undefined;
    this.swaps.clear();
  }
  cut(refresh: () => void) {
    this.cancel();
    this.base = undefined;
    this.timer = setTimeout(refresh, 80);
  }
  preview(states: ReadonlyMap<Block, State>) {
    if (
      states.size === this.swaps.size &&
      [...states].every(([b, s]) => {
        const old = this.swaps.get(b);
        return old && identity(old) === identity(s);
      })
    )
      return false;
    this.cancel();
    this.swaps = new Map(states);
    return true;
  }
  plan(
    bp: Blueprint,
    world: Neighborhood,
    ct: ReadonlyMap<Block, string>,
    slice: Slice,
    hidden: ReadonlySet<Block>
  ) {
    const version = this.version;
    if (!this.base) {
      const shows = (b: Block) => !hidden.has(b) && visible(b.pos, slice);
      const complete = !hidden.size && slice.mode === 'all';
      const shown = complete ? world : new Neighborhood({ ...bp, blocks: bp.blocks.filter(shows) });
      const keys = new Map<Block, string>();
      if (!complete)
        for (const [b, loaded] of ct) {
          if (!shows(b)) continue;
          const now = shown.signature(b.pos);
          if (now !== loaded) keys.set(b, renderKey(bp.palette[b.state], b) + ':' + loaded + ':' + now);
        }
      this.base = { shown, keys };
    }
    const { shown, keys } = this.base;
    const next = new Map(keys),
      stateOf = new Map<string, State>();
    for (const [b, state] of this.swaps) {
      const k = 'swap:' + identity(state) + ':' + renderKey(state, b) + ':' + shown.signature(b.pos);
      next.set(b, k);
      stateOf.set(k, state);
    }
    return { shown, next, stateOf, stale: () => version !== this.version };
  }
}
