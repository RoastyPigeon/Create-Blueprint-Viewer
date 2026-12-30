import { signalAppearances, type CircuitResult } from '../debug/signal-appearance.ts';
import { invalidateStations } from '../efficiency/stations.ts';
import { isAir, type Blueprint, type Block, type State } from '../blueprint.ts';
import { placedBlock } from '../placed-state.ts';
import { StateEdits, loadEdits, saveEdits, nbtIds, type SavedEdits } from '../blueprint-edits.ts';
import { pickableTypes } from '../machine-recipe-pick.ts';
import { materialKind } from '../material-kinds.ts';

interface BlueprintSession {
  key?: string;
  restored?: boolean;
  revision?: number;
  edits?: StateEdits;
  picks?: Map<Block, string>;
  items?: Set<string>;
  aliases?: Readonly<Record<string, string>>;
  mentions?: Set<string>;
}

const sessions = new WeakMap<Blueprint, BlueprintSession>();
export function sessionOf(bp: Blueprint) {
  let state = sessions.get(bp);
  if (!state) {
    state = {};
    sessions.set(bp, state);
  }
  return state;
}
export const editsOf = (bp: Blueprint) => (sessionOf(bp).edits ??= new StateEdits(bp));
export const picksOf = (bp: Blueprint) => (sessionOf(bp).picks ??= new Map<Block, string>());
export function blueprintItems(bp: Blueprint, aliases?: Readonly<Record<string, string>>) {
  const session = sessionOf(bp);
  if (session.aliases !== aliases) {
    session.aliases = aliases;
    session.items = undefined;
  }
  return (session.items ??= new Set(
    [...new Set(bp.blocks.map((b) => b.state))].flatMap((id) => {
      const state = bp.palette[id],
        kind = materialKind(state, aliases);
      return kind && !isAir(state) ? [kind.itemId] : [];
    })
  ));
}
export function savedIds(bp: Blueprint) {
  const s = sessionOf(bp);
  if (!s.mentions) {
    s.mentions = new Set();
    for (const b of bp.blocks) if (b.nbt) nbtIds(placedBlock(bp.palette[b.state], b).nbt, s.mentions);
  }
  return s.mentions;
}
export function invalidateStructure(bp: Blueprint) {
  invalidateStations(bp);
  const s = sessionOf(bp);
  s.revision = (s.revision ?? 0) + 1;
  s.mentions = undefined;
  s.items = undefined;
}
export function persistEdits(bp: Blueprint) {
  const picks: Record<string, string> = {},
    heat: Record<string, string> = {};
  for (const [b, id] of sessionOf(bp).picks ?? []) picks[b.pos.join(',')] = id;
  for (const b of sessionOf(bp).edits?.blocks() ?? []) {
    const level = bp.palette[b.state].properties.blaze;
    if (level) heat[b.pos.join(',')] = level;
  }
  saveEdits(sessionOf(bp).key, { picks, heat });
}
/** Build the base scene once per resource load. Persisted preferences enter this session only once. */
export async function drawOriginal<T>(bp: Blueprint, draw: () => Promise<T>) {
  const session = sessionOf(bp);
  const result = await editsOf(bp).withSavedStates(draw);
  if (!session.restored) {
    putEdits(bp, loadEdits(session.key));
    session.restored = true;
  }
  return result;
}

/** Simulated heat and recipe choices are not placed state. Transfer them only for
 * matching machines, leaving the persisted preferences of the import untouched. */
export function carryPreferences(previous: Blueprint, next: Blueprint, offset: Block['pos']) {
  const { edits, picks } = sessionOf(previous);
  if (!edits?.size && !picks?.size) return;
  const index = new Map(next.blocks.map((b) => [b.pos.join(','), b]));
  function locate(b: Block) {
    const dest = index.get(b.pos.map((v, i) => v + offset[i]).join(','));
    if (dest && previous.palette[b.state].name === next.palette[dest.state].name) return dest;
  }
  for (const b of edits?.blocks() ?? []) {
    const dest = locate(b),
      blaze = previous.palette[b.state].properties.blaze;
    if (dest && blaze) editsOf(next).set(dest, { blaze });
  }
  for (const [b, recipe] of picks ?? []) {
    const dest = locate(b);
    if (dest) picksOf(next).set(dest, recipe);
  }
}

export function previewStates(bp: Blueprint, signals?: CircuitResult, resolve?: (state: State) => State) {
  const states = signals ? signalAppearances(bp, signals, resolve) : new Map<Block, State>();
  for (const b of sessionOf(bp).edits?.blocks() ?? []) states.set(b, bp.palette[b.state]);
  return states;
}

export function changeRecipe(bp: Blueprint, machines: readonly Block[], id?: string) {
  const picks = picksOf(bp);
  for (const b of machines)
    if (id) picks.set(b, id);
    else picks.delete(b);
  persistEdits(bp);
}

export function changeHeat(bp: Blueprint, b: Block, level?: string) {
  if (bp.palette[b.state].name !== 'create:blaze_burner') return false;
  const edits = editsOf(bp),
    before = b.state;
  if (level === undefined) edits.reset(b);
  else edits.set(b, { blaze: level });
  if (b.state === before) return false;
  persistEdits(bp);
  return true;
}
function putEdits(bp: Blueprint, saved: SavedEdits) {
  if (!saved.picks && !saved.heat) return;
  const at = new Map(bp.blocks.map((b) => [b.pos.join(','), b]));
  if (!sessionOf(bp).picks)
    for (const [pos, id] of Object.entries(saved.picks ?? {})) {
      const b = at.get(pos);
      if (b && typeof id === 'string' && pickableTypes(bp.palette[b.state].name).length)
        picksOf(bp).set(b, id);
    }
  for (const [pos, level] of Object.entries(saved.heat ?? {})) {
    const b = at.get(pos);
    if (b && typeof level === 'string' && bp.palette[b.state].name === 'create:blaze_burner')
      editsOf(bp).set(b, { blaze: level });
  }
}
