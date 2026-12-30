import { sessionOf } from '../session/blueprint-session.ts';
import { redstoneLocked } from '../redstone-lock.ts';
import { fluidRoutes, type FluidRoutes } from '../fluid-routes.ts';
import { simulateTriggers, type SignalOverride } from '../redstone-triggers.ts';
import { redstoneGraph } from '../redstone-graph.ts';
import { transportRoutes } from '../transport-routes.ts';
import { type Blueprint, type Block, type State } from '../blueprint.ts';
import {
  kineticNetworks,
  type KineticNetworks,
  type KineticNode,
  type KineticGroup,
} from '../kinetic-networks.ts';
import { propagate, simulateSpeeds, type SpeedResult } from '../kinetic-speeds.ts';
import { isSailBlock, networkPower, type NetworkPower } from '../kinetic-sources.ts';
import { networkStress, stressNeed, type NetworkStress, type StressNeed } from '../kinetic-stress.ts';
import type { Box } from '../collision-boxes.ts';
import { fanStateAt } from '../fan-obstacles.ts';
import { fanAirflow, type FanAirflow } from '../fan-airflow.ts';
import { dynamicStructures, type DynamicStructure, type DynamicStructures } from '../dynamic-structures.ts';
import { directions, opposite, Neighborhood } from '../neighborhood.ts';
import { LocalReads } from './local-reads.ts';
import { multiblockRoot, sameMultiblock } from '../multiblocks.ts';
export type NetworkListMode = 'power' | 'transport' | 'redstone' | 'fluid';
export interface KineticSimulation {
  source: Block;
  face: string;
  rpm: number;
}
export interface FanView {
  block: Block;
  air: FanAirflow;
  speed: number;
}
// A raw propagation result also contains tentative speeds for unverified parts.
export function operatingSpeed(result: SpeedResult, node: KineticNode, overloaded = false) {
  if (overloaded) return 0;
  if (result.conflicts.length || result.unverified.has(node)) return;
  return result.speeds.get(node);
}
function localGraphs() {
  return {
    redstone: new LocalReads<import('../redstone-graph.ts').WireDecision>(),
    transport: new LocalReads<import('../transport-routes.ts').RouteDecision>(),
    fluid: new LocalReads<import('../fluid-routes.ts').PipeDecision>(),
    dynamic: new LocalReads<Block['pos']>(),
  };
}
/** One blueprint's circuit state, independent of WebGL and DOM. */
export class NetworkAnalysis {
  private local = localGraphs();
  private structures(bp: Blueprint) {
    const world = (this.cells ??= new Neighborhood(bp));
    return dynamicStructures(
      bp,
      (a, b) => sameMultiblock(world, a, b),
      this.local.dynamic,
      (b) => multiblockRoot(world, b)
    );
  }
  private readonly sourceCheck: () => boolean;
  constructor(sourceCheck: () => boolean = () => true) {
    this.sourceCheck = sourceCheck;
  }
  private revision = 0;
  private prior?: import('./kinetic-reuse.ts').PreviousDrive;
  /** Network numbers and block identities belong to a single structural revision. */
  private bind(bp: Blueprint) {
    const revision = sessionOf(bp).revision ?? 0;
    if (this.blueprint && (this.blueprint !== bp || this.revision !== revision)) this.reset();
    this.blueprint = bp;
    this.revision = revision;
  }
  /** Source changes preserve the wiring, other triggers and the manually attached motor. */
  setSignal(block?: Block, value?: SignalOverride) {
    if (!block) this.signalOverrides.clear();
    else if (value) this.signalOverrides.set(block, value);
    else this.signalOverrides.delete(block);
    this.signalValues = undefined;
    this.invalidateDrive();
  }
  // A guided experiment can use the real circuit without leaking temporary inputs to a draft.
  private beforeTrial?: Map<Block, SignalOverride>;
  previewSignals() {
    if (this.beforeTrial) throw Error('信号试验正在进行');
    const saved = (this.beforeTrial = new Map(this.signalOverrides));
    return () => {
      if (this.beforeTrial !== saved) return false;
      this.beforeTrial = undefined;
      if (
        saved.size === this.signalOverrides.size &&
        [...saved].every(([block, input]) => this.signalOverrides.get(block) === input)
      )
        return false;
      this.setSignal();
      for (const [block, input] of saved) this.signalOverrides.set(block, input);
      return true;
    };
  }
  // Only stable block addresses cross a reload. Never persist a graph or a group number.
  snapshotInputs() {
    const motor = this.simulation;
    return {
      motor: motor && { pos: motor.source.pos, face: motor.face, rpm: motor.rpm },
      signals: [...(this.beforeTrial ?? this.signalOverrides)].map(([b, setting]) => ({
        pos: b.pos,
        setting,
      })),
      anchors: [...this.assembled].map((s) => s.anchor.pos),
    };
  }
  resumeInputs(
    bp: Blueprint,
    at: (pos: Block['pos']) => Block | undefined,
    saved: ReturnType<NetworkAnalysis['snapshotInputs']>
  ) {
    this.bind(bp);
    if (saved.anchors.length) {
      this.dynamic = this.structures(bp);
      const anchors = new Set(saved.anchors.map(at));
      for (const s of this.dynamic.structures) if (anchors.has(s.anchor)) this.assembled.add(s);
    }
    for (const { pos, setting } of saved.signals) {
      const hit = at(pos);
      if (hit) this.setSignal(hit, setting);
    }
    const source = saved.motor && at(saved.motor.pos);
    if (source && saved.motor) this.simulation = { source, face: saved.motor.face, rpm: saved.motor.rpm };
    this.invalidateDrive();
  }
  /** Carry inputs and independent local decisions only. A split or newly joined network must be solved against
   * the new topology. Never reuse numeric group IDs across revisions. */
  captureInputs(bp: Blueprint) {
    const motor = this.simulation,
      signals = [...this.signalOverrides],
      anchors = [...this.assembled].map((s) => s.anchor);
    const local = this.local;
    const trace = this.signalTrace,
      groups = this.data?.groups;
    return (next: Blueprint, at: (p: Block['pos']) => Block | undefined, offset: Block['pos']) => {
      const find = (b: Block) => {
        const hit = at(b.pos.map((v, i) => v + offset[i]) as Block['pos']);
        return hit && next.palette[hit.state].name === bp.palette[b.state].name ? hit : undefined;
      };
      this.bind(next);
      if (!offset.some(Boolean)) this.local = local;
      this.signalTrace = trace;
      if (groups) this.prior = { groups, palette: bp.palette, shift: offset };
      if (anchors.length) {
        this.dynamic = this.structures(next);
        const keep = new Set(anchors.map(find));
        for (const s of this.dynamic.structures) if (keep.has(s.anchor)) this.assembled.add(s);
      }
      for (const [b, setting] of signals) {
        const hit = find(b);
        if (hit) this.signalOverrides.set(hit, setting);
      }
      const source = motor && find(motor.source);
      if (motor && source) this.simulation = { ...motor, source };
    };
  }
  reset() {
    this.beforeTrial = undefined;
    this.local = localGraphs();
    this.prior = undefined;
    this.rebuild();
    this.signalOverrides.clear();
    this.assembled.clear();
    this.simulation = undefined;
    this.dynamic = undefined;
    this.cells = undefined;
    this.blueprint = undefined;
  }
  rebuild() {
    this.signalValues = undefined;
    this.redstone = undefined;
    this.signalTrace = 'both';
    for (const set of Object.values(this.hiddenNetworks)) set.clear();
    this.invalidateDrive();
  }
  private invalidateDrive() {
    this.resolved = undefined;
    this.driveSignals = undefined;
    this.cutGroups.clear();
    this.splitFrom.clear();
    this.transport = undefined;
    this.fluids = undefined;
    this.transportSpeeds = new Map();
    this.transportSignals = undefined;
    this.fluidSignals = undefined;
    this.transportSimulation = undefined;
    this.result = undefined;
    this.simKey = '';
    this.simStress = undefined;
    this.data = undefined;
    this.power = undefined;
    this.fans = [];
    this.powerFans = [];
  }
  /**
   * Structures simulated as assembled. A blueprint stores them taken apart, so by default every
   * part stays in its network; only an assembled structure's parts leave it (they ride the contraption).
   */
  assembled = new Set<DynamicStructure>();
  data?: KineticNetworks;
  transport?: ReturnType<typeof transportRoutes>;
  /** Speeds the item routes were built with; the efficiency view takes fan directions from them. */
  transportSpeeds: ReadonlyMap<Block, number> = new Map();
  /** Pipe networks of the logistics view, built once per blueprint. */
  fluids?: FluidRoutes;
  private driveSignals?: ReturnType<typeof simulateTriggers>;
  private cutGroups = new Set<KineticGroup>();
  // A player can attach or remove a test motor without changing the switches.
  private splitFrom = new Map<KineticGroup, KineticGroup>();
  private stoppedByCut(group: KineticGroup) {
    const source = this.simulation && this.data?.byBlock.get(this.simulation.source);
    const before = this.splitFrom.get(group);
    return (
      this.cutGroups.has(group) ||
      !!(before && source && source !== group && this.splitFrom.get(source) === before)
    );
  }
  private transportSignals?: ReturnType<typeof simulateTriggers>;
  private transportSimulation?: SpeedResult;
  conduction?: Parameters<typeof redstoneGraph>[1];
  redstone?: ReturnType<typeof redstoneGraph>;
  signalOverrides = new Map<Block, SignalOverride>();
  signalValues?: ReturnType<typeof simulateTriggers>;
  signalTrace: 'both' | 'in' | 'out' = 'both';
  readonly hiddenNetworks = {
    power: new Set<number>(),
    transport: new Set<number>(),
    redstone: new Set<number>(),
    fluid: new Set<number>(),
  };
  // Both panels use one-based network numbers, including the transport graph.
  visibleNetwork(mode: NetworkListMode, number: number | undefined) {
    return number !== undefined && !this.hiddenNetworks[mode].has(number);
  }
  dynamic?: DynamicStructures;
  simulation?: KineticSimulation;
  result?: SpeedResult;
  fans: FanView[] = [];
  /** Block boxes from the loaded resources, for fan obstacles (set by the renderer). */
  collisionBoxes?: (s: State) => Box[] | undefined;
  isPackageId?: (id: string) => boolean;
  solidSide?: (s: State, face: string) => boolean | undefined;
  private simKey = '';
  private simStress?: NetworkStress;
  private blueprint?: Blueprint;
  private cells?: Neighborhood;
  /** Simulate assembling (or taking apart) one structure; its parts leave or rejoin the networks. */
  setAssembled(structure: DynamicStructure, on: boolean) {
    if (on === this.assembled.has(structure)) return;
    if (on) this.assembled.add(structure);
    else this.assembled.delete(structure);
    this.rebuild();
    // A simulated source on a part that just left the network has nothing to drive.
    if (this.simulation && on && structure.members.includes(this.simulation.source))
      this.simulation = undefined;
  }
  dynamicOf(block: Block | undefined): DynamicStructure | undefined {
    if (!block || !this.dynamic) return;
    // An assembler stands for the structure it drives, even when it rides inside another one.
    return this.dynamic.structures.find((s) => s.anchor === block) ?? this.dynamic.byBlock.get(block);
  }
  /** Signed Create speed of the part right after the virtual motor (CreativeMotor: convertToDirection). */
  static sourceSpeed(sim: KineticSimulation) {
    const motorFacing = opposite[sim.face];
    return directions[motorFacing].some((v) => v > 0) ? sim.rpm : -sim.rpm;
  }
  /** Per network: its power sources and, when they have a known speed, the resulting speeds. */
  power?: Map<KineticGroup, NetworkPower & { result?: SpeedResult; stress?: NetworkStress }>;
  powerFans: FanView[] = [];
  /** The speed result that applies to a block: the manual simulation, else (source check on) its network's own sources. */
  resultFor(block: Block | undefined) {
    if (!block) return;
    const group = this.data?.byBlock.get(block);
    if (this.result && group === this.data?.byBlock.get(this.result.source.block)) return this.result;
    return (this.sourceCheck() || this.signalOverrides.size > 0) && group
      ? this.power?.get(group)?.result
      : undefined;
  }
  /** Resolve once per drive, so efficiency and transport agree on cut, overloaded and unknown machines. */
  private resolved?: { power: NetworkAnalysis['power']; manual?: SpeedResult; speeds: Map<Block, number> };
  private operatingSpeeds(bp: Blueprint) {
    const manual = this.simulate(bp),
      power = this.computePower(bp);
    if (this.resolved?.power === power && this.resolved.manual === manual) return this.resolved.speeds;
    const speeds = new Map<Block, number>();
    const sourceGroup = manual && this.data!.byBlock.get(manual.source.block);
    for (const [group, info] of power) {
      const simulated = group === sourceGroup,
        result = simulated ? manual : info.result;
      if (!result && (!this.stoppedByCut(group) || info.sources.length)) continue;
      for (const node of group.nodes) {
        const speed = result ? operatingSpeed(result, node, !simulated && info.stress?.overstressed) : 0;
        speeds.set(node.block, speed ?? NaN);
      }
    }
    this.resolved = { power, manual, speeds };
    return speeds;
  }
  networkSpeeds(bp: Blueprint) {
    const speeds = this.operatingSpeeds(bp);
    return (b: Block) => {
      const v = speeds.get(b);
      return Number.isFinite(v) ? v : undefined;
    };
  }
  speedOf(block: Block | undefined) {
    const result = this.resultFor(block),
      group = block && this.data?.byBlock.get(block);
    if (group && this.stoppedByCut(group) && !result && !this.power?.get(group)?.sources.length) {
      const node = group.nodes.find((n) => n.block === block);
      if (node) return { node, speed: 0 };
    }
    const node = result ? group?.nodes.find((n) => n.block === block) : undefined;
    return node && result
      ? {
          node,
          speed: operatingSpeed(
            result,
            node,
            group && result !== this.result && this.power?.get(group)?.stress?.overstressed
          ),
        }
      : undefined;
  }
  /** Stress of the network a block belongs to, under the manual simulation or the network's own sources. */
  stressFor(block: Block | undefined): NetworkStress | undefined {
    const group = block && this.data?.byBlock.get(block);
    if (!group) return;
    if (this.result && group === this.data?.byBlock.get(this.result.source.block)) {
      this.simStress ??= networkStress(this.blueprint!, group, this.result, []);
      return this.simStress;
    }
    return this.sourceCheck() || this.signalOverrides.size > 0 ? this.power?.get(group)?.stress : undefined;
  }
  // Keyed by group: a rebuild makes new groups, so stale entries drop out on their own.
  private needCache = new WeakMap<KineticGroup, Map<Block, StressNeed>>();
  /** Stress need of a network without sources, per RPM at the given part (应力计算 on). */
  stressNeedFor(block: Block | undefined): StressNeed | undefined {
    const group = block && this.data?.byBlock.get(block);
    if (!group || group.nodes.length < 2 || !this.sourceCheck() || this.result) return;
    if (this.power?.get(group)?.sources.length) return;
    let byBlock = this.needCache.get(group);
    if (!byBlock) this.needCache.set(group, (byBlock = new Map()));
    let need = byBlock.get(block);
    if (!need) {
      const node = group.nodes.find((n) => n.block === block)!;
      need = stressNeed(this.blueprint!, group, node);
      byBlock.set(block, need);
    }
    return need;
  }
  sourceAt(block: Block | undefined) {
    const group = block && this.data?.byBlock.get(block);
    return group ? this.power?.get(group)?.sources.find((s) => s.node.block === block) : undefined;
  }
  /** Sources, speeds and stress of one network (computed on demand). */
  powerInfo(bp: Blueprint, group: KineticGroup) {
    return this.data ? this.computePower(bp).get(group) : undefined;
  }
  private sailCounter(bp: Blueprint) {
    const dyn = this.dynamic;
    return (anchor: Block) => {
      const s = dyn?.structures.find((x) => x.anchor === anchor);
      return s ? s.members.filter((b) => isSailBlock(bp.palette[b.state].name)).length : 0;
    };
  }
  computePower(bp: Blueprint) {
    this.ensureNetworks(bp);
    if (this.power) return this.power;
    const sails = this.sailCounter(bp);
    this.power = new Map();
    this.powerFans = [];
    const at = this.stateAt(bp);
    for (const group of this.data!.groups) {
      const info: NetworkPower & { result?: SpeedResult; stress?: NetworkStress } = networkPower(
        bp,
        group,
        sails
      );
      if (info.known.length) {
        info.result = propagate(
          bp,
          info.known
            .sort((a, b) => Math.abs(b.speed!) - Math.abs(a.speed!))
            .map((s) => ({ node: s.node, speed: s.speed! }))
        );
        info.stress = networkStress(bp, group, info.result, info.sources);
        for (const [node, speed] of info.result.speeds) {
          const state = bp.palette[node.block.state];
          if (state.name !== 'create:encased_fan') continue;
          if (!operatingSpeed(info.result, node, info.stress.overstressed)) continue;
          const air = fanAirflow(node.block, state, speed, at, this.collisionBoxes);
          if (air) this.powerFans.push({ block: node.block, air, speed });
        }
      }
      this.power.set(group, info);
    }
    return this.power;
  }
  stateAt(bp: Blueprint) {
    this.bind(bp);
    return fanStateAt((this.cells ??= new Neighborhood(bp)));
  }
  simulate(bp: Blueprint) {
    this.ensureNetworks(bp);
    const sim = this.simulation,
      group = sim && this.data!.byBlock.get(sim.source);
    if (!sim || !group) {
      this.simulation = undefined;
      this.result = undefined;
      this.simKey = '';
      this.fans = [];
      return;
    }
    const key = sim.source.pos.join(',') + '/' + sim.face + '@' + sim.rpm;
    if (key === this.simKey && this.result) return this.result;
    this.simKey = key;
    this.simStress = undefined;
    this.result = simulateSpeeds(bp, group, sim.source, NetworkAnalysis.sourceSpeed(sim), sim.face);
    const at = this.stateAt(bp);
    this.fans = [];
    for (const [node, speed] of this.result?.speeds ?? []) {
      const state = bp.palette[node.block.state];
      if (state.name !== 'create:encased_fan' || !operatingSpeed(this.result!, node)) continue;
      const air = fanAirflow(node.block, state, speed, at, this.collisionBoxes);
      if (air) this.fans.push({ block: node.block, air, speed });
    }
    return this.result;
  }
  ensureNetworks(bp: Blueprint) {
    this.bind(bp);
    if (!this.dynamic) {
      this.dynamic = this.structures(bp);
    }
    const signals = this.signals(bp);
    if (!this.data || this.driveSignals !== signals) {
      this.driveSignals = signals;
      this.power = undefined;
      this.result = undefined;
      this.simKey = '';
      const moving = this.assembled.size ? new Set([...this.assembled].flatMap((s) => s.members)) : undefined;
      this.data = kineticNetworks(
        bp,
        moving,
        signals?.simulatedPower,
        signals?.simulatedLevel,
        this.prior,
        signals?.levels
      );
      this.prior = undefined;
      this.cutGroups.clear();
      this.splitFrom.clear();
      const cuts = new Map<Block, boolean>();
      for (const [b, on] of signals?.simulatedPower ?? [])
        if (on && bp.palette[b.state].name === 'create:clutch') cuts.set(b, false);
        else if (
          !on &&
          bp.palette[b.state].name === 'create:gantry_shaft' &&
          this.data.gantries.get(b) === false
        )
          cuts.set(b, true);
      if (cuts.size) {
        const reconnected = new Map(signals?.simulatedPower);
        for (const [block, mode] of cuts) reconnected.set(block, mode);
        const connected = kineticNetworks(
            bp,
            moving,
            reconnected,
            signals?.simulatedLevel,
            undefined,
            signals?.levels
          ),
          sails = this.sailCounter(bp);
        // Apply each split once, even if several controls share the same drive.
        for (const before of new Set([...cuts.keys()].map((b) => connected.byBlock.get(b)))) {
          if (!before) continue;
          const sections = new Set(before.nodes.map((n) => this.data!.byBlock.get(n.block)));
          if (sections.size < 2) continue;
          const supplied = networkPower(bp, before, sails).known.length > 0;
          for (const group of sections)
            if (group) {
              this.splitFrom.set(group, before);
              if (supplied) this.cutGroups.add(group);
            }
        }
      }
    }
    return signals;
  }
  /** Redstone graph of the blueprint (also used by the selection card outside the redstone view). */
  /** Parts of structures simulated as assembled: they leave every network of the standing machine. */
  private moving() {
    return new Set([...this.assembled].flatMap((s) => s.members));
  }
  /** Redstone does not work on a moving structure and is not passed through its blocks. */
  ensureRedstone(bp: Blueprint) {
    this.bind(bp);
    if (this.redstone) return this.redstone;
    const moving = this.moving();
    return (this.redstone = redstoneGraph(
      moving.size ? { ...bp, blocks: bp.blocks.filter((b) => !moving.has(b)) } : bp,
      this.conduction,
      this.local.redstone
    ));
  }
  ensureSignalValues(bp: Blueprint) {
    const graph = this.ensureRedstone(bp);
    return (this.signalValues ??= simulateTriggers(bp, graph, this.signalOverrides));
  }
  /** Drive, transport and previews share the same freshly placed circuit, including before the first manual input. */
  signals(bp: Blueprint) {
    return this.ensureSignalValues(bp);
  }
  /** Stopped by redstone, as saved or as simulated. */
  locked(bp: Blueprint, b: Block) {
    return redstoneLocked(b, bp.palette[b.state], this.signals(bp)?.simulatedPower);
  }
  /** Logistics routes under the current simulation and redstone overrides, rebuilt only when stale. */
  ensureTransport(bp: Blueprint) {
    this.ensureNetworks(bp);
    const manual = this.simulate(bp);
    const signals = this.signals(bp);
    if (!this.transport || manual !== this.transportSimulation || signals !== this.transportSignals) {
      const speeds = this.operatingSpeeds(bp);
      this.transportSpeeds = speeds;
      const previous = this.transport,
        graph = transportRoutes(
          bp,
          speeds,
          this.assembled,
          signals?.simulatedPower,
          this.solidSide,
          this.isPackageId,
          this.local.transport
        );
      this.transportSignals = signals;
      const hiddenGroups = this.hiddenNetworks.transport;
      if (previous && hiddenGroups.size) {
        // A direction change can split, merge or renumber routes. Keep a group
        // hidden only if all its members previously belonged to hidden groups.
        const keep = new Set(graph.groups.map((_, index) => index + 1));
        for (const [block, index] of graph.byBlock) {
          const old = previous.byBlock.get(block);
          if (old === undefined || !hiddenGroups.has(old + 1)) keep.delete(index + 1);
        }
        hiddenGroups.clear();
        for (const id of keep) hiddenGroups.add(id);
      }
      this.transportSimulation = manual;
      this.transport = graph;
    }
    return this.transport!;
  }
  private fluidSignals?: ReturnType<typeof simulateTriggers>;
  ensureFluids(bp: Blueprint) {
    this.bind(bp);
    const signals = this.signals(bp);
    if (this.fluids && this.fluidSignals !== signals) this.fluids = undefined;
    this.fluidSignals = signals;
    return (this.fluids ??= fluidRoutes(bp, this.assembled, signals?.simulatedPower, this.local.fluid));
  }
}
