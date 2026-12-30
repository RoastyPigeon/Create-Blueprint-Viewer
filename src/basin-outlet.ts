import type { State, Block } from './blueprint.ts';
import { isFunnel, isPlainFunnel } from './block-families.ts';
import { platformInputs, processingSaw, crusher } from './containers.ts';
import { isChute } from './chute-flow.ts';
import { directions, offset, opposite, axisOf } from './neighborhood.ts';
import { plain, type Tag } from './nbt.ts';
import { walkShape } from './walk-physics.ts';

type Vec = Block['pos'];
type At = (p: Vec) => { state: State; nbt?: Tag } | undefined;
// DirectBeltInputBehaviour receivers that do not need a live network.
export function fixedDirectInput(s: State): boolean | undefined {
  if (s.name === 'create:mechanical_saw') return processingSaw(s);
  if (isPlainFunnel(s.name)) return s.properties.extracting !== 'true' && s.properties.facing === 'up';
  if (platformInputs.has(s.name)) return true;
}

// BasinBlock.canOutputTo checks the side *before* checking below it.
// Collision is approximated by the same shapes as the viewer's walk mode.
export function outletClear(side: State | undefined, direction: string) {
  if (!side) return true;
  if (isFunnel(side.name)) return side.properties.facing !== direction;
  return (
    !walkShape(side).length ||
    /^(?:minecraft:.*(?:_button|_sign|_banner|_pressure_plate)|minecraft:(?:lever|tripwire|string|structure_void))$/.test(
      side.name
    )
  );
}

export function beltMotion(s: State, b: { nbt?: Tag }, speed?: number) {
  const rpm = speed ?? plain(b.nbt)?.Speed;
  if (!Number.isFinite(rpm) || !rpm) return;
  const x = ['east', 'west'].includes(s.properties.facing);
  return x ? (rpm > 0 ? 'west' : 'east') : rpm > 0 ? 'south' : 'north';
}

export function receivesFromSide(next: ReturnType<At>, d: string, fromTunnel = false) {
  if (!next) return false;
  const s = next.state;
  if (s.name === 'create:belt')
    return fromTunnel ? axisOf(s.properties.facing) === axisOf(d) : beltMotion(s, next) !== opposite[d];
  if (isChute(s.name))
    return (
      s.name === 'create:smart_chute' ||
      (s.properties.facing ?? 'down') === 'down' ||
      s.properties.shape === 'intersection'
    );
  if (s.name === crusher) return ['down', d].includes(s.properties.facing ?? 'down');
  return fixedDirectInput(s);
}

// BasinBlockEntity.updateSpoutput walks Direction.from2DDataValue(0..3).
// The last enabled candidate wins, then a valid wrench preference overrides it.
export const outletSides = ['south', 'west', 'north', 'east'] as const;
export function basinFacing(pos: Vec, nbt: Tag | undefined, at: At) {
  const config = plain(nbt);
  const preferred = String(config?.PreferredSpoutput ?? '').toLowerCase();
  const disabled = new Set<string>(
    (Array.isArray(config?.DisabledSpoutput) ? config.DisabledSpoutput : []).map((d: unknown) =>
      String(d).toLowerCase()
    )
  );
  let out = 'down';
  for (const d of outletSides) {
    const side = offset(pos, directions[d]);
    if (!outletClear(at(side)?.state, d) || !receivesFromSide(at(offset(side, directions.down)), d)) continue;
    if (preferred === d) return d;
    if (!disabled.has(d)) out = d;
  }
  return out;
}
