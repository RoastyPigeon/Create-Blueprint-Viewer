import type { Block, State } from './blueprint.ts';
import { funnelBoxes, type Box } from './collision-boxes.ts';
import { horizontalDisplayState, isPane } from './horizontal-connections.ts';
import { directions, isCopycat, materialState, type Neighborhood } from './neighborhood.ts';

// Material is per block entity. Two panels sharing one palette entry can pass air differently.
export type FanState = State & { copiedMaterial?: State };
export function fanStateAt(world: Neighborhood) {
  return (pos: Block['pos']): FanState | undefined => {
    if (pos.some((v, i) => v < 0 || v >= world.blueprint.size[i])) return;
    const state = world.at(pos);
    if (isCopycat(state)) return { ...state, copiedMaterial: materialState(world.blockAt(pos)) };
    if (isPane(state.name)) return horizontalDisplayState(state, world.blockAt(pos)!, world);
    return state;
  };
}

// IronBarsBlock: the centre and up to four 2 px arms. Decorative edge faces
// in a resource pack are not collision boxes.
function paneBoxes(p: State['properties']): Box[] {
  const a = 7 / 16,
    b = 9 / 16,
    boxes: Box[] = [[a, 0, a, b, 1, b]];
  if (p.west === 'true') boxes.push([0, 0, a, a, 1, b]);
  if (p.east === 'true') boxes.push([b, 0, a, 1, 1, b]);
  if (p.north === 'true') boxes.push([a, 0, 0, b, 1, a]);
  if (p.south === 'true') boxes.push([a, 0, b, b, 1, 1]);
  return boxes;
}

// Create AllShapes.CASING_3PX sits opposite FACING. STEP_BOTTOM / STEP_TOP
// occupy the half on the facing side. A material can bypass the wind test,
// but the physical support for a dropped item stays the same.
function copycatBoxes(s: State): Box[] | undefined {
  const panel = s.name === 'create:copycat_panel';
  const dir = directions[s.properties.facing ?? (panel ? 'up' : 'south')];
  if (!dir || (!panel && dir[1])) return;
  const axis = dir.findIndex((v) => v !== 0),
    width = panel ? 3 / 16 : 1 / 2;
  const box: Box = [0, 0, 0, 1, 1, 1];
  if (dir[axis] > 0 === panel) box[axis + 3] = width;
  else box[axis] = 1 - width;
  if (!panel) box[s.properties.half === 'top' ? 1 : 4] = 0.5;
  return [box];
}

export function fanCollisionBoxes(s: State, model?: (state: State) => Box[] | undefined) {
  if (isPane(s.name)) return paneBoxes(s.properties);
  if (s.name.endsWith('_slab')) {
    const type = s.properties.type ?? 'bottom';
    return [[0, type === 'top' ? 0.5 : 0, 0, 1, type === 'bottom' ? 0.5 : 1, 1]] as Box[];
  }
  if (isCopycat(s)) return copycatBoxes(s);
  return funnelBoxes(s) ?? model?.(s);
}
