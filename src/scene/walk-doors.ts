import type { Block, State } from '../blueprint.ts';

type Lookup = (pos: Block['pos']) => Block | undefined;
export function isWalkDoor(s: State) {
  return /_(door|trapdoor|fence_gate)$/.test(s.name) && /^(true|false)$/.test(s.properties.open);
}

export function doorHint(s: State, editing: boolean, shift: boolean) {
  if (editing && shift) return '右键贴面放置 · 保留门';
  const iron = needsPower(s);
  const action = s.properties.open === 'true' ? '关门' : '开门';
  if (editing) return (iron ? '铁门需要红石' : '右键' + action) + ' · Shift + 右键贴面放置';
  return iron ? '右键临时' + action + ' · 游戏中需要红石' : '右键' + action;
}

export const needsPower = (s: State) => /^minecraft:iron_(door|trapdoor)$/.test(s.name);

// Keep a walk-only layer over the existing redstone preview, never edit the palette.
export class WalkDoors {
  private entries = new Map<Block, State>();
  get active() {
    return this.entries.size > 0;
  }
  clear() {
    this.entries.clear();
  }
  current(b: Block, base: State) {
    return this.entries.get(b) ?? base;
  }
  compose(states: ReadonlyMap<Block, State>, lookup: Lookup) {
    if (!this.active) return states;
    const result = new Map(states);
    for (const [b, s] of this.entries) if (lookup(b.pos) === b) result.set(b, s);
    return result;
  }
  // Ordinary edits can rebuild Block instances and move the schematic origin.
  rebase(delta: Block['pos'], lookup: Lookup, state: (b: Block) => State) {
    const old = this.entries;
    this.entries = new Map();
    for (const [b, s] of old) {
      const [x, y, z] = b.pos;
      const now = lookup([x + delta[0], y + delta[1], z + delta[2]]);
      if (!now) continue;
      const base = state(now);
      if (
        base.name !== s.name ||
        !isWalkDoor(base) ||
        ['facing', 'hinge', 'half', 'powered'].some((k) => base.properties[k] !== s.properties[k])
      )
        continue;
      this.entries.set(now, { ...base, properties: { ...base.properties, open: s.properties.open } });
    }
  }
  toggle(b: Block, editing: boolean, lookup: Lookup, state: (b: Block) => State, blocked: () => boolean) {
    const s = this.current(b, state(b));
    if (!isWalkDoor(s) || (editing && needsPower(s))) return false;
    const parts = [b];
    if (s.name.endsWith('_door')) {
      const [x, y, z] = b.pos;
      const lower = s.properties.half === 'lower';
      const other = lookup([x, y + (lower ? 1 : -1), z]);
      if (other) {
        const peer = state(other);
        if (
          peer.name === s.name &&
          peer.properties.half === (lower ? 'upper' : 'lower') &&
          peer.properties.facing === s.properties.facing &&
          peer.properties.hinge === s.properties.hinge
        )
          parts.push(other);
      }
    }
    const previous = this.entries;
    this.entries = new Map(previous);
    const open = String(s.properties.open !== 'true');
    for (const part of parts) {
      const base = state(part);
      if (base.properties.open === open) this.entries.delete(part);
      else this.entries.set(part, { ...base, properties: { ...base.properties, open } });
    }
    if (blocked()) {
      this.entries = previous;
      return false;
    }
    return true;
  }
}
