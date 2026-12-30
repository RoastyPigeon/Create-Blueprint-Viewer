import { GAUGE_SCALE, UNREACHED, CONFLICT, SOURCE, ISOLATED, OVERSTRESSED, DYNAMIC, networkColor, structureBorder, type Stroke, EDGE_LAYER, SYMBOL_LAYER, DISC_LAYER, GEAR_LINK_LAYER, FAN_LAYER, LABEL_LAYER } from './kinetic-style.ts';
export * from './kinetic-style.ts';
import {
  NetworkAnalysis,
  type NetworkListMode,
  type KineticSimulation,
  type FanView,
} from './debug/network-analysis.ts';
export type { NetworkListMode, KineticSimulation, FanView } from './debug/network-analysis.ts';
import { signalArrowMaterial } from './signal-arrow.ts';
import { type ActorRow } from './structure-actors.ts';
import { packageGeometry, packageMaterials } from './package-marker.ts';
import { KineticLineOcclusion, NETWORK_MASK_LAYER } from './kinetic-line-occlusion.ts';
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  PlaneGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  FrontSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  Scene,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  type Camera,
  type Material,
  type Ray,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isAir, visible, type Blueprint, type Block, type Slice } from './blueprint.ts';
import { gearsMesh, type KineticGroup, type KineticNode } from './kinetic-networks.ts';
import { halfLines, mergedOutline, selectedAxis, transmissionLines, type Segment } from './kinetic-paths.ts';
import { KineticTargets, markerSize, type KineticTarget } from './kinetic-targets.ts';
import { formatRpm, speedBand, SPEED_BANDS, type SpeedResult } from './kinetic-speeds.ts';
import { writeStrokes } from './outline-layer.ts';
import { blockCenter, placeMarkers, shadeByNormal } from './overlay-marks.ts';
import { visibleAirLength } from './slice-display.ts';
import { FAN_PROCESS_COLOR } from './fan-airflow.ts';
import { type DynamicStructure } from './dynamic-structures.ts';
import { axisOf, directions } from './neighborhood.ts';
import { drawRedstone } from './kinetic-redstone-view.ts';
import { drawTransport } from './kinetic-transport-view.ts';
import { drawDynamic } from './kinetic-dynamic-view.ts';
import { drawRatio, drawSpeed, drawStress, drawMotionTag } from './efficiency-gauges.ts';
import { drawEfficiency } from './efficiency/analysis.ts';
import type { Callout } from './efficiency/leader-layer.ts';
import {
  defaultEfficiency,
  type EfficiencyInfo,
  type EfficiencySettings,
} from './kinetic-efficiency-view.ts';

const COGWHEELS = new Set(
  [
    'cogwheel',
    'large_cogwheel',
    'andesite_encased_cogwheel',
    'brass_encased_cogwheel',
    'andesite_encased_large_cogwheel',
    'brass_encased_large_cogwheel',
  ].map((id) => 'create:' + id)
);
const gearRadius = (n: KineticNode) => (n.ports.gear === 'large' ? Math.SQRT2 - 0.5 : 0.5);
// Ring in the XZ plane with outward tick teeth; Create's small cogwheel shows 8 teeth, the large one 16.
// The instance is scaled by the gear radius, so stroke and tooth sizes are divided by it here:
// every gear ends up with the same line width and tooth size in the world.
const RING_STROKE = 0.046,
  TOOTH = [0.119, 0.146, 0.073] as const; // the former large-gear look, now for every size
// Drawn once per gear in every occlusion pass: keep the vertices shared (indexed) and the segments few.
function toothedRing(teeth: number, radius: number, dashed = false, stroke = RING_STROKE) {
  const parts: BufferGeometry[] = [],
    t = stroke / radius,
    [w, h, d] = TOOTH.map((v) => v / radius);
  if (dashed)
    for (let i = 0; i < 12; i++)
      parts.push(new TorusGeometry(1, t, 5, 2, Math.PI / 12).rotateZ((i * Math.PI) / 6));
  else parts.push(new TorusGeometry(1, t, 5, 40));
  for (let i = 0; i < (dashed ? 0 : teeth); i++)
    parts.push(new BoxGeometry(w, h, d).translate(0, 1 + h / 2, 0).rotateZ((i * 2 * Math.PI) / teeth));
  const merged = mergeGeometries(parts)!.rotateX(-Math.PI / 2);
  for (const p of parts) p.dispose();
  return merged;
}
export function nodeAxis(node: KineticNode) {
  return (
    node.ports.axis ??
    (node.ports.shafts.length ? (axisOf(node.ports.shafts[0]) as 'x' | 'y' | 'z') : undefined)
  );
}
// A 270° arc with an arrow head, turning counter-clockwise around +Z.
function spinGeometry() {
  const sweep = Math.PI * 1.5,
    arc = new TorusGeometry(1, 0.075, 6, 28, sweep),
    head = new ConeGeometry(0.2, 0.42, 10);
  // At angle 0 the counter-clockwise tangent is +Y, the cone's own apex direction.
  head.translate(0, 0.21, 0).rotateZ(sweep).translate(Math.cos(sweep), Math.sin(sweep), 0);
  const merged = mergeGeometries([arc.toNonIndexed(), head.toNonIndexed()])!;
  arc.dispose();
  head.dispose();
  return merged;
}

export interface KineticOptions {
  fullTransport: boolean;
  lines: boolean;
  highlight: boolean;
  invertHighlight: boolean;
  consumers: boolean;
  /** Toothed pitch ring with a faint fill (default gear style). */

  /** Dynamic-structure view: mark every block that can assemble a moving structure. */
  assemblers: boolean;
  actorLabels: boolean;
  /** Grey out networks without a power source; networks whose sources have a known speed show it. */
  sourceCheck: boolean;
  /** Power view: grey outlines of structures simulated as assembled (the selected one keeps its outline). */
  assembledOutlines: boolean;
}
/** What the rainbow debug view shows. */
export type KineticMode = 'power' | 'dynamic' | 'transport' | 'redstone' | 'efficiency';
interface Wheel {
  node: KineticGroup['nodes'][number];
  network: number;
  color: Color;
}
const STRESS_BAR = { height: 0.03, centerY: -0.12 };
const NOTE_GAP = 0.004;
/** Bottom edge just above the top of the stress bar. */
export const MOTOR_NOTE = {
  height: 0.026,
  get centerY() {
    return -(STRESS_BAR.height * (1 - STRESS_BAR.centerY) + NOTE_GAP) / this.height;
  },
};
export function gaugePadding(unit: number) {
  const gap = Math.min(NOTE_GAP, -STRESS_BAR.centerY * STRESS_BAR.height);
  return Math.min(2, (unit * GAUGE_SCALE * gap * 0.99) / 2);
}

export class KineticOverlay extends Scene {
  landmarks?: import('./debug/landmarks.ts').Landmarks;
  options: KineticOptions = {
    fullTransport: false,
    lines: true,
    highlight: true,
    invertHighlight: false,
    consumers: false,
    assemblers: true,
    actorLabels: true,
    sourceCheck: false,
    assembledOutlines: true,
  };
  mode: KineticMode = 'power';
  /** Efficiency view: assumed speed and saw settings, and what the last draw counted. */
  efficiency: EfficiencySettings = { ...defaultEfficiency };
  callouts: Callout[] = [];
  splitStations = new Set<Block>();
  refreshEfficiency: () => void = () => {};
  efficiencyCounts = { machines: 0, logistics: 0 };
  /** Rates shown on each block in the efficiency view, for the selection card. */
  efficiencyInfo = new Map<Block, EfficiencyInfo[]>();
  /** Efficiency view filters: kinds switched off, parts on no item network, and counts for the panel. */
  efficiencyFilter = {
    hiddenKinds: new Set<string>(),
    showUnlinked: true,
    counts: new Map<string, number>(),
    unlinked: 0,
  };
  // Keep the existing view API; graph construction and simulation are independently testable.
  readonly analysis = new NetworkAnalysis(() => this.options.sourceCheck);
  static sourceSpeed = NetworkAnalysis.sourceSpeed;
  rebuild() {
    this.analysis.rebuild();
    this.targets.clear();
  }
  setAssembled(structure: DynamicStructure, on: boolean) {
    this.analysis.setAssembled(structure, on);
    this.targets.clear();
  }
  get data() {
    return this.analysis.data;
  }
  get transport() {
    return this.analysis.transport;
  }
  get transportSpeeds() {
    return this.analysis.transportSpeeds;
  }
  get fluids() {
    return this.analysis.fluids;
  }
  get assembled() {
    return this.analysis.assembled;
  }
  get signalOverrides() {
    return this.analysis.signalOverrides;
  }
  get hiddenNetworks() {
    return this.analysis.hiddenNetworks;
  }
  get redstone() {
    return this.analysis.redstone;
  }
  get dynamic() {
    return this.analysis.dynamic;
  }
  get result() {
    return this.analysis.result;
  }
  get power() {
    return this.analysis.power;
  }
  get powerFans() {
    return this.analysis.powerFans;
  }
  get fans() {
    return this.analysis.fans;
  }
  get signalTrace() {
    return this.analysis.signalTrace;
  }
  set signalTrace(v: NetworkAnalysis['signalTrace']) {
    this.analysis.signalTrace = v;
  }
  get signalValues() {
    return this.analysis.signalValues;
  }
  get efficiencyUsesNetwork() {
    return this.efficiency.useNetwork ?? !!this.simulation;
  }
  get simulation() {
    return this.analysis.simulation;
  }
  set simulation(v: NetworkAnalysis['simulation']) {
    // Attaching or adjusting a motor starts a new comparison. A fixed estimate can still be chosen afterwards.
    if (v && this.efficiency.useNetwork === false) this.efficiency.useNetwork = undefined;
    this.analysis.simulation = v;
  }
  get collisionBoxes() {
    return this.analysis.collisionBoxes;
  }
  set collisionBoxes(v: NetworkAnalysis['collisionBoxes']) {
    this.analysis.collisionBoxes = v;
  }
  get solidSide() {
    return this.analysis.solidSide;
  }
  set solidSide(v: NetworkAnalysis['solidSide']) {
    this.analysis.solidSide = v;
  }
  get isPackageId() {
    return this.analysis.isPackageId;
  }
  set isPackageId(v: NetworkAnalysis['isPackageId']) {
    this.analysis.isPackageId = v;
  }
  get conduction() {
    return this.analysis.conduction;
  }
  set conduction(v: NetworkAnalysis['conduction']) {
    this.analysis.conduction = v;
  }
  visibleNetwork = this.analysis.visibleNetwork.bind(this.analysis);
  dynamicOf = this.analysis.dynamicOf.bind(this.analysis);
  resultFor = this.analysis.resultFor.bind(this.analysis);
  networkSpeeds = this.analysis.networkSpeeds.bind(this.analysis);
  speedOf = this.analysis.speedOf.bind(this.analysis);
  stressFor = this.analysis.stressFor.bind(this.analysis);
  stressNeedFor = this.analysis.stressNeedFor.bind(this.analysis);
  sourceAt = this.analysis.sourceAt.bind(this.analysis);
  powerInfo = this.analysis.powerInfo.bind(this.analysis);
  stateAt = this.analysis.stateAt.bind(this.analysis);
  ensureNetworks = this.analysis.ensureNetworks.bind(this.analysis);
  ensureRedstone = this.analysis.ensureRedstone.bind(this.analysis);
  locked = this.analysis.locked.bind(this.analysis);
  ensureTransport = this.analysis.ensureTransport.bind(this.analysis);
  ensureFluids = this.analysis.ensureFluids.bind(this.analysis);

  /** Structures whose outline the user switched on in the dynamic-structure view. */
  displayed = new Set<DynamicStructure>();
  /** Which routes the logistics view draws. */
  transportLayer: 'all' | 'items' | 'packages' | 'fluids' = 'all';
  fluidFocus?: number;
  /** Networks shown for the picked part: its own and those the fluid goes on into. */
  fluidGroups?: Set<number>;
  transportVisible = 0;
  readonly storageOutlines = new Group();
  storageEdge = new MeshBasicMaterial({ depthTest: true, depthWrite: false, toneMapped: false });
  transportMembers?: Set<Block>;
  /** Item networks in focus when several parts are picked together. */
  transportGroups?: Set<number>;
  transportFocus?: number;
  /** Blocks picked together (a whole network, every part of an issue): the views follow all of them, not only the selected one. */
  focusGroup: Block[] = [];
  /** Parts drawn as one mark with this block in the efficiency view. */
  efficiencyGroup(block: Block | undefined) {
    if (this.mode !== 'efficiency' || !block) return [];
    const all = new Set((this.efficiencyInfo.get(block) ?? []).flatMap((i) => i.members ?? []));
    return all.size > 1 ? [...all] : [];
  }
  /** While choosing where the virtual motor goes, free shaft ports are marked. */
  placing = false;
  compactMotor = false;
  actorRows: ActorRow[] = [];
  actorVisitOrder = true;
  actorMotion = new Map<DynamicStructure, string>();
  hiddenActorLabels = new Set<Block>();
  private labels = new Group();
  actorAt(ray: import('three').Raycaster) {
    if (!this.visible) return;
    const mask = ray.layers.mask;
    // Rings, bars and tags that stand for a block: clicking one selects that block.
    const marks = this.labels.children.filter((s) => s.visible && s.userData.block);
    if (marks.length)
      try {
        ray.layers.set(LABEL_LAYER);
        const hit = ray.intersectObjects(marks, false)[0];
        if (hit) return { block: hit.object.userData.block as Block, point: hit.point };
      } finally {
        ray.layers.mask = mask;
      }
    if (this.mode !== 'dynamic' || !this.options.actorLabels) return;
    try {
      ray.layers.set(LABEL_LAYER);
      const hit = ray.intersectObjects(
        this.labels.children.filter((s) => s.userData.actor),
        false
      )[0];
      if (hit) return { block: hit.object.userData.actor as Block, point: hit.point };
    } finally {
      ray.layers.mask = mask;
    }
  }
  private beam = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    toneMapped: false,
  });
  private chevron = new MeshBasicMaterial({ toneMapped: false });
  focused?: KineticGroup;
  shown: KineticGroup[] = [];
  targets = new KineticTargets();
  private geometry = new BoxGeometry();
  private lineOcclusion = new KineticLineOcclusion();
  useNetworkMask = false;
  edge = new MeshBasicMaterial({ depthTest: false, depthWrite: false, toneMapped: false });
  /** Beads on fluid routes, one per pipe block (coloured per instance). */
  fluidBead = new MeshBasicMaterial({ depthTest: false, depthWrite: false, toneMapped: false });
  /** Pumps: a solid shaded diamond; back faces are culled, so it reads as one shape rather than crossing wires. */
  fluidPump = new MeshBasicMaterial({
    vertexColors: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  /** Boxes on routes that carry packages (coloured per instance). */
  packageBox = packageMaterials();
  private packageGeometry = packageGeometry();
  private pumpGeometry = new OctahedronGeometry(0.5);
  signalArrow = signalArrowMaterial();
  private arrowQuad = new PlaneGeometry(1, 1);
  marker = new MeshBasicMaterial({ color: 0xffce77, vertexColors: true, toneMapped: false });
  private markerGeometry = new BoxGeometry();
  /** Power sources while 应力计算 is on: a green diamond above the block centre. */
  sourceMarker = new MeshBasicMaterial({ color: 0x5ff0a0, vertexColors: true, toneMapped: false });
  private sourceGeometry = new OctahedronGeometry(0.5);
  private back = new MeshBasicMaterial({ side: BackSide, colorWrite: false });
  front = new MeshBasicMaterial({
    side: FrontSide,
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  meshes = new Map<string, InstancedMesh>();
  constructor() {
    super();
    this.visible = false;
    this.storageOutlines.visible = false;
    this.labels.layers.set(LABEL_LAYER);
    shadeByNormal(this.markerGeometry);
    shadeByNormal(this.sourceGeometry);
    shadeByNormal(this.pumpGeometry);
  }
  private labelCache = new Map<string, SpriteMaterial>();
  private labelMaterial(text: string, color = '#ffffff', orderBadge = false) {
    const k = (orderBadge ? 'order:' : 'label:') + text + color;
    let m = this.labelCache.get(k);
    if (m) return m;
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d')!,
      font = orderBadge ? '800 48px system-ui,sans-serif' : '600 44px system-ui,sans-serif';
    ctx.font = font;
    const w = Math.ceil(ctx.measureText(text).width) + 28;
    canvas.width = w;
    canvas.height = 64;
    ctx.font = font;
    ctx.fillStyle = orderBadge ? '#141b24' : 'rgba(16,21,27,.86)';
    ctx.beginPath();
    const inset = orderBadge ? 2 : 0;
    ctx.roundRect(inset, inset, w - 2 * inset, 64 - 2 * inset, 14);
    ctx.fill();
    if (orderBadge) {
      ctx.strokeStyle = '#ffd57a';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, 34);
    m = new SpriteMaterial({
      map: new CanvasTexture(canvas),
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    m.userData.aspect = w / 64;
    this.labelCache.set(k, m);
    return m;
  }
  private releaseMesh(mesh: InstancedMesh) {
    if (mesh.userData.ownsGeometry) mesh.geometry.dispose();
    mesh.dispose();
  }
  reset() {
    this.landmarks?.clear();
    this.splitStations.clear();
    this.callouts = [];
    this.analysis.reset();
    for (const material of this.labelCache.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.labelCache.clear();
    this.useNetworkMask = false;
    this.lineOcclusion.releaseTargets();
    for (const mesh of this.meshes.values()) this.releaseMesh(mesh);
    this.clear();
    this.storageOutlines.clear();
    this.storageOutlines.visible = false;
    this.transportMembers = undefined;
    this.transportGroups = undefined;
    this.focusGroup = [];
    this.meshes.clear();
    this.targets.clear();
    this.focused = undefined;
    this.shown = [];
    this.visible = false;
    this.fluidFocus = undefined;
    this.fluidGroups = undefined;
    this.transportVisible = 0;
    this.labels.clear();
    this.actorRows = [];
    this.actorMotion.clear();
    this.hiddenActorLabels.clear();
    this.displayed.clear();
    this.mode = 'power';
    this.efficiencyFilter.hiddenKinds.clear();
    this.efficiencyFilter.showUnlinked = true;
    this.efficiencyInfo.clear();
  }
  /**
   * Where a virtual motor can sit: a shaft port of the part whose neighbouring cell is empty.
   * Prefers the face nearest to the clicked point.
   */
  motorFace(bp: Blueprint, block: Block, point?: Vector3): { face: string } | { error: string } {
    const node = this.data?.byBlock.get(block)?.nodes.find((n) => n.block === block);
    if (!node) return { error: '这个方块不在动力网里' };
    if (!node.ports.shafts.length) return { error: '这个部件没有轴口，无法直接接入动力源' };
    const at = this.stateAt(bp);
    const free = node.ports.shafts.filter((face) => {
      const s = at(block.pos.map((v, i) => v + directions[face][i]) as Block['pos']);
      return !s || /^minecraft:(?:cave_|void_)?air$/.test(s.name);
    });
    if (!free.length) return { error: '这个部件的轴口都已被相邻方块占住' };
    if (!point) return { face: free[0] };
    const d = point.clone().sub(new Vector3(...block.pos).addScalar(0.5));
    free.sort((a, b) => new Vector3(...directions[b]).dot(d) - new Vector3(...directions[a]).dot(d));
    return { face: free[0] };
  }
  batch(name: string, material: Material, count: number, order: number) {
    let mesh = this.meshes.get(name);
    if (count && (!mesh || mesh.instanceMatrix.count < count)) {
      if (mesh) {
        mesh.removeFromParent();
        this.releaseMesh(mesh);
      }
      let geometry: BufferGeometry =
        material === this.marker
          ? this.markerGeometry
          : material === this.sourceMarker
            ? this.sourceGeometry
            : this.geometry;
      if (name === 'signal-arrows') geometry = this.arrowQuad;
      const symbol = [
        'centers',
        'gear-links',
        'gear-discs',
        'spin-arcs',
        'gear-teeth-small',
        'gear-teeth-large',
        'gear-dashed',
        'gear-dashed-large',
        'gear-contacts',
      ].includes(name);
      if (name === 'fan-chevrons') geometry = new ConeGeometry(0.16, 0.34, 10);
      if (name === 'fluid-beads') geometry = new OctahedronGeometry(0.5, 1);
      if (material === this.fluidPump) geometry = this.pumpGeometry;
      if (name.startsWith('package-')) geometry = this.packageGeometry;
      if (symbol || name === 'front-depth') {
        let kind = 0;
        switch (name) {
          case 'gear-links':
          case 'centers':
            geometry = new CylinderGeometry(0.5, 0.5, 1, 10);
            kind = 1;
            break;
          case 'gear-discs':
            geometry = new CylinderGeometry(1, 1, 0.1, 24);
            kind = 3;
            break;
          case 'spin-arcs':
            geometry = spinGeometry();
            break;
          // Kind 4: gear marks whose occlusion follows the gear centre (see kinetic-line-occlusion).
          case 'gear-teeth-small':
            geometry = toothedRing(8, 0.5);
            kind = 4;
            break;
          case 'gear-teeth-large':
            geometry = toothedRing(16, Math.SQRT2 - 0.5);
            kind = 4;
            break;
          case 'gear-dashed':
            geometry = toothedRing(0, 0.5, true);
            kind = 4;
            break;
          case 'gear-dashed-large':
            geometry = toothedRing(0, Math.SQRT2 - 0.5, true);
            kind = 4;
            break;
          case 'gear-contacts':
            geometry = new OctahedronGeometry(1);
            kind = 4;
            break;
          default:
            geometry = new BoxGeometry();
        }
        const kinds = new Float32Array(geometry.getAttribute('position').count).fill(kind);
        geometry.setAttribute('symbolKind', new Float32BufferAttribute(kinds, 1));
        geometry.setAttribute('networkId', new InstancedBufferAttribute(new Float32Array(count), 1));
      }
      mesh = new InstancedMesh(geometry, material, count);
      mesh.userData.ownsGeometry =
        symbol || name === 'front-depth' || name === 'fan-chevrons' || name === 'fluid-beads';
      mesh.name = name;
      mesh.renderOrder = order;
      if (
        material === this.front ||
        material === this.edge ||
        material === this.signalArrow ||
        material === this.fluidBead ||
        material === this.fluidPump ||
        name.startsWith('package-')
      )
        mesh.layers.set(EDGE_LAYER);
      if (symbol) {
        mesh.layers.set(SYMBOL_LAYER);
        mesh.layers.enable(NETWORK_MASK_LAYER);
      }
      if (name === 'gear-discs') mesh.layers.enable(DISC_LAYER);
      // Rings, teeth and contacts are drawn last over everything and their disc already fills the masks, so they stay out of them.
      // Gear outlines are drawn after fills and shaft lines, so a neighbour's fill or a shaft passing
      // through never cuts them; another network in front still hides them (see kinetic-line-occlusion).
      if (
        [
          'gear-links',
          'gear-contacts',
          'gear-teeth-small',
          'gear-teeth-large',
          'gear-dashed',
          'gear-dashed-large',
        ].includes(name)
      ) {
        mesh.layers.set(GEAR_LINK_LAYER);
        if (name === 'gear-links') mesh.layers.enable(NETWORK_MASK_LAYER);
      }
      if (name === 'fan-beams' || name === 'fan-chevrons') mesh.layers.set(FAN_LAYER);
      this.meshes.set(name, mesh);
      (material === this.storageEdge ? this.storageOutlines : this).add(mesh);
    }
    if (mesh) {
      mesh.count = count;
      mesh.visible = count > 0;
    }
    return mesh;
  }
  private drawSpins(spins: { node: KineticNode; speed: number; color: Color }[]) {
    const mesh = this.batch('spin-arcs', this.lineOcclusion.lines, spins.length, 1);
    if (!mesh?.visible) return;
    const ids = mesh.geometry.getAttribute('networkId'),
      m = new Matrix4(),
      q = new Quaternion(),
      p = new Vector3(),
      s = new Vector3(),
      z = new Vector3(0, 0, 1),
      axis = new Vector3();
    spins.forEach(({ node, speed, color }, i) => {
      const a = nodeAxis(node)!,
        r = node.ports.gear === 'large' ? Math.SQRT2 - 0.38 : node.ports.gear ? 0.62 : 0.34;
      axis.set(a === 'x' ? 1 : 0, a === 'y' ? 1 : 0, a === 'z' ? 1 : 0).multiplyScalar(Math.sign(speed));
      // Counter-clockwise around -axis is clockwise around +axis.
      m.compose(p.fromArray(node.block.pos).addScalar(0.5), q.setFromUnitVectors(z, axis), s.setScalar(r));
      this.landmarks?.add('spin', new Vector3(0.21, -1, 0).applyMatrix4(m).toArray(), node.block);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color);
      ids.setX(i, this.data!.byBlock.get(node.block)!.index);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    ids.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  private drawFans(fans: FanView[], slice: Slice, hidden: ReadonlySet<Block>) {
    const parts: { start: Vector3; dir: Vector3; flow: Vector3; from: number; to: number; color: Color }[] =
      [];
    for (const { block, air } of fans) {
      const dir = new Vector3(...directions[air.side]),
        flow = new Vector3(...directions[air.flow]),
        face = new Vector3(...block.pos).addScalar(0.5).addScaledVector(dir, 0.5);
      const length = visibleAirLength(block, directions[air.side], air.length, slice, hidden);
      if (!length) continue;
      for (const seg of air.segments) {
        const to = Math.min(seg.to, length);
        if (to <= seg.from) continue;
        parts.push({
          start: face,
          dir,
          flow,
          from: seg.from,
          to,
          color: new Color(FAN_PROCESS_COLOR[seg.process ?? 'air']),
        });
      }
    }
    const beams = this.batch('fan-beams', this.beam, parts.length, 7);
    const marks: { pos: Vector3; dir: Vector3; color: Color }[] = [];
    for (const part of parts)
      for (let d = part.from + 0.6; d < part.to; d += 1.5)
        marks.push({
          pos: part.start.clone().addScaledVector(part.dir, d),
          dir: part.flow,
          color: part.color.clone().lerp(new Color(0xffffff), 0.35),
        });
    const cones = this.batch('fan-chevrons', this.chevron, marks.length, 6);
    const m = new Matrix4(),
      q = new Quaternion(),
      s = new Vector3(),
      c = new Vector3(),
      up = new Vector3(0, 1, 0);
    if (beams?.visible) {
      parts.forEach(({ start, dir, from, to, color }, i) => {
        const len = to - from;
        s.set(0.72, 0.72, 0.72).setComponent(Math.abs(dir.x) ? 0 : Math.abs(dir.y) ? 1 : 2, len);
        m.compose(c.copy(start).addScaledVector(dir, (from + to) / 2), q.identity(), s);
        beams.setMatrixAt(i, m);
        beams.setColorAt(i, color);
      });
      beams.instanceMatrix.needsUpdate = true;
      beams.instanceColor!.needsUpdate = true;
      beams.computeBoundingSphere();
    }
    if (cones?.visible) {
      marks.forEach(({ pos, dir, color }, i) => {
        m.compose(pos, q.setFromUnitVectors(up, dir), s.setScalar(1));
        cones.setMatrixAt(i, m);
        cones.setColorAt(i, color);
      });
      cones.instanceMatrix.needsUpdate = true;
      cones.instanceColor!.needsUpdate = true;
      cones.computeBoundingSphere();
    }
  }
  drawStrokes(name: string, strokes: Stroke[], material: Material, order: number) {
    const count = strokes.reduce((sum, s) => sum + s.segments.length, 0),
      mesh = this.batch(name, material, count, order);
    if (!mesh || !count) return;
    // Shared with every other outline (outline-layer.ts); the network id feeds this view's occlusion masks.
    const ids = mesh.geometry.getAttribute('networkId');
    writeStrokes(mesh, strokes, (i, s) => ids?.setX(i, (s as Stroke).network));
    if (ids) ids.needsUpdate = true;
  }
  private drawWheels(wheels: Wheel[], bp: Blueprint) {
    const isCog = (w: Wheel) => COGWHEELS.has(bp.palette[w.node.block.state].name);
    // Each size has its own geometry so the instance scale (the radius) never thickens strokes.
    const large = (w: Wheel) => w.node.ports.gear === 'large';
    const sets: [string, Wheel[], boolean][] = [
      ['gear-discs', wheels, false],
      ['gear-teeth-small', wheels.filter((w) => isCog(w) && !large(w)), true],
      ['gear-teeth-large', wheels.filter((w) => isCog(w) && large(w)), true],
      // Machines with a built-in cog (mixer, millstone, arm, crafter, pump…) get a dashed ring.
      ['gear-dashed', wheels.filter((w) => !isCog(w) && !large(w)), true],
      ['gear-dashed-large', wheels.filter((w) => !isCog(w) && large(w)), true],
    ];
    const m = new Matrix4(),
      position = new Vector3(),
      scale = new Vector3(),
      rotation = new Quaternion(),
      up = new Vector3(0, 1, 0);
    const axes = { x: new Vector3(1, 0, 0), y: up, z: new Vector3(0, 0, 1) };
    for (const [name, list, flat] of sets) {
      const mesh = this.batch(
        name,
        name === 'gear-discs' ? this.lineOcclusion.discDepth : this.lineOcclusion.lines,
        list.length,
        name === 'gear-discs' ? 2 : 1
      );
      if (!mesh?.visible) continue;
      const ids = mesh.geometry.getAttribute('networkId');
      list.forEach(({ node, network, color }, i) => {
        const radius = gearRadius(node);
        scale.set(radius, flat ? radius : 1, radius);
        rotation.setFromUnitVectors(up, axes[node.ports.axis!]);
        m.compose(position.fromArray(node.block.pos).addScalar(0.5), rotation, scale);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, color);
        ids.setX(i, network);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      ids.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
  /** Meshing gears touch at one rim point; mark it instead of joining the centres. */
  private gearContacts(
    nodes: KineticNode[],
    selected: Block | undefined,
    network: number,
    color: Color,
    contacts: { pos: Vector3; color: Color; network: number; size?: number }[]
  ) {
    const shown = new Set(nodes),
      c = new Vector3(),
      o = new Vector3();
    for (const node of nodes) {
      if (!node.ports.gear) continue;
      for (const other of node.neighbors) {
        if (!shown.has(other) || !other.ports.gear) continue;
        const d = other.block.pos.map((v, i) => v - node.block.pos[i]) as Block['pos'];
        if (
          !gearsMesh(
            node.ports,
            other.ports,
            d,
            d.reduce((s, v) => s + Math.abs(v), 0)
          )
        )
          continue;
        const ra = gearRadius(node),
          rb = gearRadius(other),
          mine = node.block === selected,
          theirs = other.block === selected;
        if (!mine && !theirs && node.block.pos.join() > other.block.pos.join()) continue;
        c.fromArray(node.block.pos).addScalar(0.5);
        o.fromArray(other.block.pos).addScalar(0.5);
        const at = c.clone().lerp(o, ra / (ra + rb));
        if ((!mine && !theirs) || mine) {
          this.landmarks?.add('gear', at.toArray());
          contacts.push({ pos: at, color, network });
        }
        // Speed ratio of the neighbour relative to the selected gear.
        if (mine && ra !== rb)
          this.addGauge('ratio:' + (ra > rb), () => drawRatio(ra > rb), at.clone().lerp(o, 0.45), 0.034, 2e6);
      }
    }
  }
  addLabel(text: string, pos: Vector3, height: number, color?: string, orderBadge = false) {
    if (typeof document === 'undefined') return;
    const material = this.labelMaterial(text, color, orderBadge),
      sprite = new Sprite(material);
    sprite.position.copy(pos);
    sprite.scale.set(height * material.userData.aspect, height, 1);
    sprite.renderOrder = 20;
    sprite.layers.set(LABEL_LAYER);
    this.labels.add(sprite);
    return sprite;
  }
  /**
   * A picture that keeps the same size on screen at any distance (efficiency rings and bars).
   * `height` is in view units at distance 1 (about 1.2 × that share of the viewport height).
   */
  addGauge(key: string, draw: () => HTMLCanvasElement, pos: Vector3, height: number, priority = 0) {
    if (typeof document === 'undefined') return;
    let m = this.labelCache.get('gauge:' + key);
    if (!m) {
      const canvas = draw();
      m = new SpriteMaterial({
        map: new CanvasTexture(canvas),
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        sizeAttenuation: false,
      });
      m.userData.aspect = canvas.width / canvas.height;
      this.labelCache.set('gauge:' + key, m);
    }
    const sprite = new Sprite(m);
    // Everything a little larger than first drawn: the numbers must read at a glance.
    const size = height * GAUGE_SCALE;
    sprite.position.copy(pos);
    sprite.scale.set(size * m.userData.aspect, size, 1);
    sprite.renderOrder = 20;
    sprite.userData.gauge = priority;
    sprite.layers.set(LABEL_LAYER);
    this.labels.add(sprite);
    return sprite;
  }
  /** Hide fixed-size gauges that would overlap a more important one on screen (drawn first: higher priority, then nearer). */
  private declutter(renderer: WebGLRenderer, camera: Camera) {
    const gauges = this.labels.children.filter((s) => s.userData.gauge !== undefined);
    if (!gauges.length) return;
    renderer.getSize(this.screenSize);
    const w = this.screenSize.x,
      h = this.screenSize.y,
      unit = (camera.projectionMatrix.elements[5] * h) / 2,
      // The note, stress bar and dial scale with the viewport. A fixed
      // 2 px margin on both sides used to suppress the middle bar on short screens.
      padY = gaugePadding(unit),
      p = new Vector3(),
      camPos = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const items = gauges
      .map((g) => {
        p.copy(g.position).project(camera);
        // The box sits where the sprite is drawn: its anchor (center) may be off the middle.
        const c = (g as Sprite).center,
          sw = g.scale.x * unit,
          sh = g.scale.y * unit,
          x = ((p.x + 1) / 2) * w + (0.5 - c.x) * sw,
          y = ((1 - p.y) / 2) * h + (c.y - 0.5) * sh;
        return {
          g,
          front: p.z < 1,
          box: [x - sw / 2 - 2, y - sh / 2 - padY, x + sw / 2 + 2, y + sh / 2 + padY],
          priority: g.userData.gauge as number,
          distance: g.position.distanceTo(camPos),
        };
      })
      .sort((a, b) => b.priority - a.priority || a.distance - b.distance);
    const kept: number[][] = [];
    for (const it of items) {
      const [x0, y0, x1, y1] = it.box,
        clash = kept.some((k) => x0 < k[2] && k[0] < x1 && y0 < k[3] && k[1] < y1);
      it.g.visible = it.front && !clash;
      if (it.g.visible) kept.push(it.box);
    }
  }
  private screenSize = new Vector2();
  private drawContacts(contacts: { pos: Vector3; color: Color; network: number; size?: number }[]) {
    const mesh = this.batch('gear-contacts', this.lineOcclusion.lines, contacts.length, 1);
    if (!mesh?.visible) return;
    const ids = mesh.geometry.getAttribute('networkId'),
      m = new Matrix4(),
      q = new Quaternion(),
      s = new Vector3(0.075, 0.075, 0.075);
    contacts.forEach(({ pos, color, network, size }, i) => {
      m.compose(pos, q, s.setScalar(size ?? 0.1));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color);
      ids.setX(i, network);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    ids.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  /** Dynamic structures, the redstone-driven networks and the cut groups, rebuilt only when stale. */
  update(
    bp: Blueprint | undefined,
    on: boolean,
    selected: Block | undefined,
    slice: Slice,
    hidden: Set<Block>,
    deferEfficiencyPage = false
  ) {
    this.callouts = [];
    this.landmarks?.clear();
    this.visible = on;
    this.storageOutlines.visible = on && this.mode === 'transport';
    this.targets.clear();
    if (!on || !bp) return;
    // Marks of the mode left behind (fluid beads, package boxes, signal arrows…) must not stay in the next one.
    for (const mesh of this.meshes.values()) {
      mesh.count = 0;
      mesh.visible = false;
    }
    if (!this.labels.parent) this.add(this.labels);
    this.labels.clear();
    // Only prune between frames, after detaching sprites using these textures.
    for (const [key, material] of this.labelCache) {
      if (this.labelCache.size <= 256) break;
      this.labelCache.delete(key);
      material.map?.dispose();
      material.dispose();
    }
    if (this.mode === 'redstone') return this.updateRedstone(bp, selected, slice, hidden);
    this.ensureNetworks(bp);
    if (!this.data) return;
    if (this.mode === 'transport') return this.updateTransport(bp, selected, slice, hidden);
    if (this.mode === 'dynamic') return this.updateDynamic(bp, selected, slice, hidden);
    if (this.mode === 'efficiency')
      return drawEfficiency(
        this,
        bp,
        selected,
        slice,
        hidden,
        this.efficiencyUsesNetwork ? this.networkSpeeds(bp) : undefined,
        deferEfficiencyPage
      );
    const sim = this.analysis.simulate(bp);
    const power =
      !sim && (this.options.sourceCheck || this.signalOverrides.size > 0)
        ? this.analysis.computePower(bp)
        : undefined;
    const candidate = sim
      ? this.data.byBlock.get(sim.source.block)
      : selected && this.data.byBlock.get(selected);
    const group = (this.focused =
      sim || this.visibleNetwork('power', candidate?.index) ? candidate : undefined);
    this.shown = (group ? [group] : this.data.groups).filter((g) => this.visibleNetwork('power', g.index));
    const sourceMarks: Block[] = [];
    const bodies: KineticTarget[] = [],
      markers: Block[] = [],
      edges: Stroke[] = [],
      lines: Stroke[] = [],
      gearLinks: Stroke[] = [];
    const members = this.options.highlight ? new Set<Block>() : undefined;
    const wheels: Wheel[] = [],
      spins: { node: KineticNode; speed: number; color: Color }[] = [],
      contacts: { pos: Vector3; color: Color; network: number; size?: number }[] = [];
    let visibleGroups = 0;
    for (const network of this.data.groups) {
      if (!this.visibleNetwork('power', network.index)) continue;
      const shown = !group || network === group;
      const nodes = network.nodes.filter((n) => !hidden.has(n.block) && visible(n.block.pos, slice));
      for (const { block } of nodes) {
        const target = this.targets.add(bp, block);
        if (!shown) continue;
        bodies.push(target);
        members?.add(block);
        if (this.options.consumers && target.impact) markers.push(block);
        if (power?.get(network)?.sources.some((src) => src.node.block === block)) sourceMarks.push(block);
      }
      if (!shown || !nodes.length) continue;
      visibleGroups++;
      if (sim) {
        this.simulatedStrokes(bp, sim, network.index, nodes, edges, lines, wheels, spins, contacts, selected);
        continue;
      }
      // A lone part forms no transmission: grey, no outline.
      const info = power?.get(network);
      // An overstressed network stops in game: draw it in one alert colour instead of its speeds.
      const overstressed = !!info?.stress?.overstressed;
      if (info?.result && !overstressed) {
        this.simulatedStrokes(
          bp,
          info.result,
          network.index,
          nodes,
          edges,
          lines,
          wheels,
          spins,
          contacts,
          selected
        );
        continue;
      }
      // Source check: a network without any power source turns grey.
      const unpowered = !!power && !info?.sources.length;
      const single = network.nodes.length === 1,
        color = overstressed ? OVERSTRESSED : single || unpowered ? ISOLATED : networkColor(network.index);
      if (this.options.lines) {
        const bright = color.clone().lerp(new Color(0xffffff), 0.76);
        for (const node of nodes)
          if (node.ports.gear && node.ports.axis) {
            wheels.push({ node, network: network.index, color: node.block === selected ? bright : color });
          }
        const focusNode = selected && nodes.find((n) => n.block === selected),
          axis = focusNode && selectedAxis(focusNode);
        const paths = transmissionLines(nodes);
        this.gearContacts(
          nodes,
          selected,
          network.index,
          color.clone().lerp(new Color(0xffffff), 0.6),
          contacts
        );
        lines.push({
          network: network.index,
          segments: paths.shafts,
          width: axis ? 0.05 : 0.075,
          color: axis ? color.clone().multiplyScalar(0.72) : color.clone().lerp(new Color(0xffffff), 0.16),
        });
        if (axis) lines.push({ network: network.index, segments: [axis], width: 0.12, color: bright });
      }
    }
    // Parts carried by a moving structure: grey contour when one of them, its anchor, or the anchor's network is in view.
    // Assembled structures show as one grey unit (their parts have left the networks), unless switched off.
    const structures = this.options.assembledOutlines ? this.assembled : [];
    for (const s of structures) {
      const parts = s.members.filter((b) => !hidden.has(b) && visible(b.pos, slice));
      if (parts.length)
        edges.push({ network: 0, segments: mergedOutline(parts), width: 0.014, color: DYNAMIC });
    }
    if (this.placing) {
      // Free shaft ports of the parts in view: where a virtual motor can go.
      const port = new Color(0xffd36b),
        at = this.stateAt(bp);
      for (const network of this.shown)
        for (const node of network.nodes) {
          if (hidden.has(node.block) || !visible(node.block.pos, slice)) continue;
          for (const face of node.ports.shafts) {
            const s = at(node.block.pos.map((v, i) => v + directions[face][i]) as Block['pos']);
            if (s && !/^minecraft:(?:cave_|void_)?air$/.test(s.name)) continue;
            contacts.push({
              pos: new Vector3(...node.block.pos)
                .addScalar(0.5)
                .addScaledVector(new Vector3(...directions[face]), 0.62),
              color: port,
              network: network.index,
              size: 0.17,
            });
          }
        }
    }
    if (this.landmarks) {
      for (const line of lines) {
        for (const [a, b] of line.segments) this.landmarks.line('shaft', a, b);
      }
    }
    this.drawStrokes('centers', lines, this.lineOcclusion.lines, 1);
    this.drawStrokes('gear-links', gearLinks, this.lineOcclusion.lines, 1);
    this.drawContacts(contacts);
    this.drawWheels(wheels, bp);
    this.drawSpins(spins);
    this.drawFans(
      (sim ? this.fans : power ? this.powerFans : []).filter((f) => {
        const network = this.data!.byBlock.get(f.block);
        return (!group || network === group) && this.visibleNetwork('power', network?.index);
      }),
      slice,
      hidden
    );
    // Speed dial (below) and stress bar (above) over each network's source; a speed dial over the picked part.
    if (sim || power) {
      const speedOf = this.networkSpeeds(bp),
        top = (b: Block) => new Vector3(...b.pos).addScalar(0.5).add(new Vector3(0, 0.9, 0));
      const shownBlock = (b: Block) => !hidden.has(b) && visible(b.pos, slice);
      const dial = (b: Block, priority: number) => {
        const rpm = speedOf(b);
        if (rpm === undefined || !rpm) return;
        const picked = b === selected,
          g = this.addGauge(
            'speed:' + rpm + '|' + picked,
            () => drawSpeed(rpm, SPEED_BANDS, picked),
            top(b),
            0.05,
            priority
          );
        if (g) {
          g.center.set(0.5, 1);
          g.userData.block = b;
        }
      };
      for (const network of this.shown) {
        const info = power?.get(network);
        const source =
          sim && this.data!.byBlock.get(sim.source.block) === network
            ? sim.source.block
            : (info?.sources.find((s) => s.speed) ?? info?.sources[0])?.node.block;
        if (!source || !shownBlock(source)) continue;
        const priority = source === selected ? 1e6 : network.nodes.length;
        dial(source, priority);
        const stress = this.stressFor(source);
        if (stress && (stress.stress || stress.capacity)) {
          const picked = source === selected,
            g = this.addGauge(
              'stress:' + stress.stress + '|' + stress.capacity + '|' + stress.overstressed + '|' + picked,
              () => drawStress(stress.stress, stress.capacity, stress.overstressed, picked),
              top(source),
              STRESS_BAR.height,
              priority + 0.5
            );
          if (g) {
            g.center.set(0.5, STRESS_BAR.centerY);
            g.userData.block = source;
            this.landmarks?.add('stress', g.position.toArray(), source, undefined, g);
          }
        }
      }
      if (selected && shownBlock(selected) && this.data!.byBlock.has(selected)) dial(selected, 1e6);
    }
    this.useNetworkMask = visibleGroups > 1 && (wheels.length > 0 || !!this.meshes.get('centers')?.visible);
    this.edge.depthTest = true;
    this.drawStrokes('edges', edges, this.edge, 4);
    const back = this.batch('back-depth', this.back, markers.length ? bodies.length : 0, 0);
    const edgeDepth = edges.length > 0;
    const front = this.batch(
      'front-depth',
      this.front,
      edgeDepth || this.useNetworkMask ? bodies.length : 0,
      3
    );
    if (front) {
      front.layers.set(NETWORK_MASK_LAYER);
      if (edgeDepth) front.layers.enable(EDGE_LAYER);
    }
    const ids = front?.geometry.getAttribute('networkId');
    const matrix = new Matrix4(),
      center = new Vector3(),
      size = new Vector3();
    if (back?.visible || front?.visible) {
      bodies.forEach(({ block, bounds }, i) => {
        bounds.getSize(size);
        matrix.makeScale(size.x, size.y, size.z).setPosition(bounds.getCenter(center));
        if (back?.visible) back.setMatrixAt(i, matrix);
        if (front?.visible) {
          front.setMatrixAt(i, matrix);
          ids!.setX(i, this.data!.byBlock.get(block)!.index);
        }
      });
      if (ids && front?.visible) ids.needsUpdate = true;
      for (const m of [back, front])
        if (m?.visible) {
          m.instanceMatrix.needsUpdate = true;
          m.computeBoundingSphere();
        }
    }
    if (this.landmarks) {
      for (const b of markers) this.landmarks.cube('consumer', blockCenter(b.pos), b, markerSize);
    }
    const dots = this.batch('consumers', this.marker, markers.length, 2);
    if (dots?.visible)
      placeMarkers(
        dots,
        markers.map((b) => blockCenter(b.pos)),
        [markerSize, markerSize, markerSize]
      );
    const diamonds = this.batch('sources', this.sourceMarker, sourceMarks.length, 2);
    if (diamonds?.visible)
      placeMarkers(
        diamonds,
        sourceMarks.map((b) => blockCenter(b.pos)),
        [0.3, 0.42, 0.3]
      );
    if (this.options.invertHighlight && members) return this.outside(bp, members, slice, hidden);
    return members?.size ? members : undefined;
  }
  /**
   * Dynamic-structure view: each structure is one unit with its own colour and label;
   * picking any block selects the innermost structure holding it.
   */
  outside(
    bp: Blueprint,
    inside: ReadonlySet<Block> | ReadonlyMap<Block, DynamicStructure>,
    slice: Slice,
    hidden: Set<Block>
  ) {
    return new Set(
      bp.blocks.filter(
        (b) => !inside.has(b) && !hidden.has(b) && visible(b.pos, slice) && !isAir(bp.palette[b.state])
      )
    );
  }
  private updateRedstone(bp: Blueprint, selected: Block | undefined, slice: Slice, hidden: Set<Block>) {
    return drawRedstone(this, bp, selected, slice, hidden);
  }
  private updateTransport(bp: Blueprint, selected: Block | undefined, slice: Slice, hidden: Set<Block>) {
    return drawTransport(this, bp, selected, slice, hidden);
  }
  private updateDynamic(bp: Blueprint, selected: Block | undefined, slice: Slice, hidden: Set<Block>) {
    return drawDynamic(this, bp, selected, slice, hidden);
  }
  private simulatedStrokes(
    bp: Blueprint,
    sim: SpeedResult,
    network: number,
    nodes: KineticNode[],
    edges: Stroke[],
    lines: Stroke[],
    wheels: Wheel[],
    spins: { node: KineticNode; speed: number; color: Color }[],
    contacts: { pos: Vector3; color: Color; network: number; size?: number }[],
    selected: Block | undefined
  ) {
    const tone = (n: KineticNode) => {
      const v = sim.speeds.get(n);
      return v === undefined ? UNREACHED : new Color(speedBand(v).color);
    };
    const white = new Color(0xffffff),
      center = (b: Block) => b.pos.map((v) => v + 0.5) as Block['pos'];
    if (this.options.lines) {
      const { halves } = halfLines(nodes),
        byColor = new Map<number, Stroke>();
      // Thicker strokes with a dark rim (see renderOver) set the simulation apart from the network view.
      for (const { node, segment } of halves) {
        const c = tone(node),
          k = c.getHex();
        let s = byColor.get(k);
        if (!s) {
          s = { network, segments: [], width: 0.1, color: c };
          byColor.set(k, s);
          lines.push(s);
        }
        s.segments.push(segment);
      }
      this.gearContacts(nodes, selected, network, white, contacts);
      // Parts joined without gears and turning alike (shaft runs, wheel rows, chain-drive columns, belts)
      // share one arrow; a long group gets one at each end. Every gear keeps its own arrow.
      const shownNodes = new Set(nodes),
        grouped = new Set<KineticNode>();
      const alike = (a: KineticNode, b: KineticNode) =>
        !b.ports.gear &&
        shownNodes.has(b) &&
        sim.speeds.get(b) === sim.speeds.get(a) &&
        nodeAxis(b) === nodeAxis(a) &&
        ((a.ports.belt && b.ports.belt) ||
          a.block.pos.reduce((d, v, i) => d + Math.abs(v - b.block.pos[i]), 0) === 1);
      const order = (a: KineticNode, b: KineticNode) =>
        a.block.pos[0] - b.block.pos[0] || a.block.pos[1] - b.block.pos[1] || a.block.pos[2] - b.block.pos[2];
      for (const node of nodes) {
        if (node.ports.gear && node.ports.axis) wheels.push({ node, network, color: tone(node) });
        const speed = sim.speeds.get(node);
        if (!speed || !nodeAxis(node) || grouped.has(node)) continue;
        const color = tone(node).clone().lerp(white, 0.3);
        if (node.ports.gear) {
          spins.push({ node, speed, color });
          continue;
        }
        const members = [node];
        grouped.add(node);
        for (let i = 0; i < members.length; i++)
          for (const n of members[i].neighbors)
            if (!grouped.has(n) && alike(members[i], n)) {
              grouped.add(n);
              members.push(n);
            }
        const ends = members.filter((m) => !(m.ports.belt && !m.ports.shafts.length)).sort(order);
        if (!ends.length) continue;
        spins.push({ node: ends[0], speed, color });
        if (members.length > 8 && ends.length > 1) spins.push({ node: ends[ends.length - 1], speed, color });
      }
    }
    const motor = this.simulation;
    // Leave the empty shaft cell unobscured while building. Simulation and
    // the sidebar readout remain live. Restore the guide when choosing a port.
    if (motor && (!this.compactMotor || this.placing) && nodes.some((n) => n === sim.source)) {
      // The virtual motor sits in the empty cell against the chosen shaft port.
      const cell = motor.source.pos.map((v, i) => v + directions[motor.face][i]) as Block['pos'];
      edges.push({
        network,
        segments: mergedOutline([{ pos: cell, state: 0 }]),
        width: 0.045,
        color: SOURCE,
      });
      lines.push({
        network,
        segments: [[center({ pos: cell, state: 0 }), center(motor.source)]],
        width: 0.14,
        color: SOURCE,
      });
      // Same anchor as the source's speed dial (below it) and stress bar (above it): the note goes on top of both.
      const text = '模拟动力源 ' + (motor.rpm > 0 ? '+' : '−') + formatRpm(motor.rpm);
      const note = this.addGauge(
        'motor:' + text,
        () => drawMotionTag('rotate', text, '#ffe7a8'),
        new Vector3(...motor.source.pos).addScalar(0.5).add(new Vector3(0, 0.9, 0)),
        MOTOR_NOTE.height,
        2e6
      );
      if (note) note.center.set(0.5, MOTOR_NOTE.centerY);
    }
    for (const c of sim.conflicts) {
      edges.push({ network, segments: mergedOutline([c.a.block, c.b.block]), width: 0.04, color: CONFLICT });
      lines.push({
        network,
        segments: [[center(c.a.block), center(c.b.block)]],
        width: 0.15,
        color: CONFLICT,
      });
    }
    const blockers = (this.simulation ? this.fans : this.powerFans)
      .filter((f) => nodes.some((n) => n.block === f.block))
      .flatMap((f) => (f.air.blocker ? [{ pos: f.air.blocker, state: 0 }] : []));
    if (blockers.length)
      edges.push({ network, segments: mergedOutline(blockers), width: 0.03, color: new Color(0xffa040) });
  }
  hit(ray: Ray) {
    if (!this.visible) return;
    if (this.mode === 'transport' && this.transportFocus !== undefined) {
      const hit = this.targets.pick(
        ray,
        (b) =>
          this.transportMembers?.has(b) ??
          (this.transportGroups
            ? this.transportGroups.has(this.transport!.byBlock.get(b)!)
            : this.transport?.byBlock.get(b) === this.transportFocus)
      );
      if (hit) return hit;
    }
    if (this.focused) {
      const hit = this.targets.pick(ray, (b) => this.data!.byBlock.get(b) === this.focused);
      if (hit) return hit;
    }
    return this.targets.pick(ray);
  }
  markerAt(ray: Ray) {
    if (!this.visible || !this.options.consumers) return;
    const hit = this.hit(ray);
    if (
      hit?.onMarker &&
      hit.impact &&
      (this.shown.length !== 1 || this.data?.byBlock.get(hit.block) === this.shown[0])
    )
      return hit;
  }
  /** Labels, rings and bars: drawn last of all (after the selection box) so nothing covers them. */
  renderLabels(renderer: WebGLRenderer, camera: Camera) {
    if (!this.visible || !this.labels.children.length) return;
    const auto = renderer.autoClear,
      mask = camera.layers.mask;
    try {
      renderer.autoClear = false;
      this.declutter(renderer, camera);
      camera.layers.set(LABEL_LAYER);
      renderer.render(this, camera);
    } finally {
      camera.layers.mask = mask;
      renderer.autoClear = auto;
    }
  }
  renderOver(renderer: WebGLRenderer, camera: Camera) {
    if (!this.visible) return;
    const auto = renderer.autoClear,
      mask = camera.layers.mask;
    try {
      renderer.autoClear = false;
      this.lineOcclusion.setAppearance(!!this.result, 0.16);
      const discs = this.meshes.get('gear-discs');
      this.lineOcclusion.prepare(renderer, camera, this, this.useNetworkMask);
      // Air currents keep the scene depth, so solid blocks in front still cover them.
      if (this.meshes.get('fan-beams')?.visible) {
        camera.layers.set(FAN_LAYER);
        renderer.render(this, camera);
      }
      if (this.meshes.get('edges')?.visible) {
        camera.layers.set(EDGE_LAYER);
        renderer.clearDepth();
        renderer.render(this, camera);
      }
      if (
        [
          'centers',
          'gear-teeth-small',
          'gear-teeth-large',
          'gear-dashed',
          'gear-dashed-large',
          'spin-arcs',
        ].some((n) => this.meshes.get(n)?.visible) ||
        discs?.visible
      ) {
        camera.layers.set(SYMBOL_LAYER);
        renderer.clearDepth();
        renderer.render(this, camera);
        if (discs?.visible) {
          camera.layers.set(DISC_LAYER);
          discs.material = this.lineOcclusion.discFace;
          try {
            renderer.render(this, camera);
          } finally {
            discs.material = this.lineOcclusion.discDepth;
          }
        }
      }
      // Contact marks are diagram marks on the gears. A solid face must not erase its own mark.
      if (
        [
          'gear-links',
          'gear-contacts',
          'gear-teeth-small',
          'gear-teeth-large',
          'gear-dashed',
          'gear-dashed-large',
        ].some((n) => this.meshes.get(n)?.visible)
      ) {
        camera.layers.set(GEAR_LINK_LAYER);
        renderer.clearDepth();
        renderer.render(this, camera);
      }
      if (this.meshes.get('consumers')?.visible || this.meshes.get('sources')?.visible) {
        camera.layers.set(0);
        renderer.clearDepth();
        renderer.render(this, camera);
      }
    } finally {
      camera.layers.mask = mask;
      renderer.autoClear = auto;
    }
  }
  dispose() {
    this.reset();
    this.packageGeometry.dispose();
    for (const m of Object.values(this.packageBox)) {
      m.map?.dispose();
      m.dispose();
    }
    this.lineOcclusion.dispose();
    for (const m of [
      this.storageEdge,
      this.edge,
      this.fluidBead,
      this.fluidPump,
      this.marker,
      this.sourceMarker,
      this.front,
      this.back,
      this.beam,
      this.chevron,
    ])
      m.dispose();
    this.geometry.dispose();
    this.markerGeometry.dispose();
    this.sourceGeometry.dispose();
    this.pumpGeometry.dispose();
    this.signalArrow.dispose();
    this.arrowQuad.dispose();
  }
}
