import type { Block } from '../blueprint.ts';

export type Landmark =
  | 'itemArrow'
  | 'unknownDirection'
  | 'itemExit'
  | 'pipeArrow'
  | 'pipeExit'
  | 'pump'
  | 'bead'
  | 'source'
  | 'signalArrow'
  | 'sense'
  | 'quasi'
  | 'gauge'
  | 'actor'
  | 'assembler'
  | 'consumer'
  | 'gear'
  | 'spin'
  | 'stress'
  | 'shaft';
type SpriteBounds = {
  visible: boolean;
  scale?: { x: number; y: number };
  center?: { x: number; y: number };
  material?: { sizeAttenuation: boolean };
};
export type MarkPoint = {
  at: Block['pos'];
  owner?: Block;
  value?: string;
  visible?: boolean;
  sprite?: SpriteBounds;
  side?: number;
};

// Optional, scoped to a guide. Renderers report the same positions used for
// their geometry, *after* filtering by slice, selection, layer and network.
export class Landmarks {
  readonly groups = new Map<Landmark, MarkPoint[]>();
  clear() {
    this.groups.clear();
  }
  add(kind: Landmark, at: Block['pos'], owner?: Block, value?: string, sprite?: SpriteBounds) {
    let group = this.groups.get(kind);
    if (!group) this.groups.set(kind, (group = []));
    const mark: MarkPoint = sprite
      ? {
          at,
          owner,
          value,
          sprite,
          get visible() {
            return sprite.visible;
          },
        }
      : { at, owner, value };
    group.push(mark);
    return mark;
  }
  cube(kind: 'source' | 'consumer', at: Block['pos'], owner: Block, side: number) {
    this.add(kind, at, owner).side = side;
  }
  line(kind: Landmark, a: readonly number[], b: readonly number[], owner?: Block) {
    this.add(kind, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], owner);
  }
}
