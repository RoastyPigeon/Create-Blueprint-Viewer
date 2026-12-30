import type { Block, Blueprint, State } from '../blueprint.ts';
import { isLockablePassage } from '../block-families.ts';
import { overrideLook, type simulateTriggers } from '../redstone-triggers.ts';

export type CircuitResult = ReturnType<typeof simulateTriggers>;

// Only change properties with a known steady-state meaning. A pulse can toggle
// a copper bulb or move a piston, but the input alone cannot give its final state.
function inputLook(s: State, on: boolean, level: number): Record<string, string> | undefined {
  const p = s.properties;
  const id = s.name;
  if (id === 'minecraft:redstone_lamp') return { lit: String(on) };
  if (id === 'minecraft:hopper') return { enabled: String(!on) };
  if (id === 'create:controller_rail') return { power: String(level) };
  if (id === 'minecraft:dropper' || id === 'minecraft:dispenser' || id === 'minecraft:crafter')
    return { triggered: String(on) };
  if (/(?:_door|_trapdoor|_fence_gate)$/.test(id)) {
    if (on === (p.powered === 'true')) return;
    return { powered: String(on), open: String(on) };
  }
  // A repeater may have a locked side input, a torch inverts, and the
  // comparator output can differ from both inputs. Use their outputs below.
  if (id === 'minecraft:repeater' || id === 'minecraft:comparator') return;
  if (isLockablePassage(id) || p.powered !== undefined) return { powered: String(on) };
}

// Render the resolved initial circuit and later overrides through the same path.
// Unknown results keep their original appearance.
export function signalAppearances(
  bp: Blueprint,
  result: CircuitResult,
  resolve: (state: State) => State = (s) => s
) {
  const looks = new Map<Block, State>();
  const state = (b: Block) => resolve(bp.palette[b.state]);
  function renderInput(b: Block, on: boolean) {
    if (result.unknown.has(b)) return;
    const s = state(b);
    const patch = inputLook(s, on, result.simulatedLevel.get(b) ?? 0);
    if (patch && Object.entries(patch).some(([k, value]) => s.properties[k] !== value))
      looks.set(b, { ...s, properties: { ...s.properties, ...patch } });
  }
  for (const [b, on] of result.simulatedPower) if (!result.gantries?.has(b)) renderInput(b, on);
  for (const [b, on] of result.gantries ?? []) renderInput(b, on);
  for (const b of result.changedOutputs) {
    if (result.unknown.has(b)) continue;
    const s = looks.get(b) ?? state(b);
    const strength = result.outputs.get(b)!;
    if (s.name === 'minecraft:redstone_wire') {
      if (Number(s.properties.power ?? 0) !== strength)
        looks.set(b, { ...s, properties: { ...s.properties, power: String(strength) } });
      continue;
    }
    const look = overrideLook(s, { enabled: strength > 0, strength });
    const locked = result.locked.get(b);
    if (locked !== undefined && (s.properties.locked === 'true') !== locked)
      looks.set(b, { ...s, properties: { ...(look ?? s).properties, locked: String(locked) } });
    else if (look) looks.set(b, look);
  }
  return looks;
}
