import { isolatedPreview } from './edit/preview-models.ts';
import { machineBounds } from './edit/blank.ts';
import { preparePreviewFaces } from './edit/preview-faces.ts';
import { EditGroups } from './scene/edit-groups.ts';
import { SceneVariants } from './scene/variants.ts';
import { PointerIntent } from './ui/pointer-intent.ts';
import { efficiencyHighlight } from './efficiency/analysis.ts';
import { LeaderLayer, type Callout } from './efficiency/leader-layer.ts';
import { builtinConduction } from './conduction.ts';
import { horizontalDisplayState } from './horizontal-connections.ts';
import { FrogTargetOverlay } from './frogport.ts';
import { LinkOverlay } from './link-overlay.ts';
import { activePanelSlots, panelBounds, pickedPanelSlot } from './factory-panels.ts';
import { factoryPathSurfaces, pathDisposition } from './factory-paths.ts';
import { linksForSelection, linkBlocks, type LinkMode } from './saved-links.ts';
import { NetworkForeground } from './network-foreground.ts';
import { installNavigationBoost } from './navigation-boost.ts';
import {
  highlightTones,
  type HighlightLevels,
  emphasizedBlocks,
  networkBrightness,
  tintInstances,
  enableVertexColors,
  tintEntity,
  withVertexColors,
} from './network-emphasis.ts';
import { thinShaft } from './kinetic-paths.ts';
import {
  KineticOverlay,
  type KineticMode,
  type KineticOptions,
  type KineticSimulation,
  type NetworkListMode,
} from './kinetic-overlay.ts';
import type { DynamicStructure } from './dynamic-structures.ts';
import { NetworkOverlay } from './network-overlay.ts';
import { valueCanvas } from './diode-display.ts';
import { GhostComposer } from './ghost-composer.ts';
import { applyGhostOpacity, ghostOpacity } from './ghost-material.ts';
import { StaticBatch, StaticBudget, type StaticPiece } from './static-batch.ts';
import { GeometryBatches } from './geometry-batches.ts';
import { entityDisposition, entitySurfaces } from './entity-surfaces.ts';
import { GlueOverlay } from './glue-overlay.ts';
import { isMultiblock, multiblockSignature } from './multiblocks.ts';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Blueprint, type Slice, type State, type Block, visible, isAir } from './blueprint.ts';
import { TextureSources } from './scene/texture-sources.ts';
import { Resources } from './resources.ts';
import { modelBoxes, fullCube } from './collision-boxes.ts';
import { solidSide } from './solid-sides.ts';
import { blockSurfaces, intentionallyInvisible, renderKey, type Surface } from './model-parts.ts';
import { signCanvas } from './sign-text.ts';
import { sliceBatches, blockDisposition } from './slice-display.ts';
import { componentNotes } from './components.ts';
import { Neighborhood, Visibility } from './neighborhood.ts';
import { hasCT, isStainedGlass } from './connected-textures.ts';
import { isPipeModel } from './pipe-parts.ts';
import { isFluid } from './fluids.ts';
import { hasAdjacentComponents, engineShaft } from './adjacent-components.ts';
import { selectionAnchor, type SelectionAnchor } from './selection-anchor.ts';
import { isCrusherGap, wheelsBeside } from './crushing-wheels.ts';
import { OutlineLayer } from './outline-layer.ts';
import { SelectionHighlight } from './selection-highlight.ts';
interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  hideAgainst?: number[];
}
interface Batch {
  variant?: boolean;
  mesh: THREE.InstancedMesh;
  ghost: THREE.InstancedMesh;
  all: Block[];
  shown: Block[];
  ghostShown: Block[];
  hideAgainst?: number[];
}
interface StaticOwner {
  block?: Block;
  hideAgainst?: number[];
  supports?: Block['pos'][];
  ends?: Block[];
}
export class Viewer {
  private frogTargetOverlay = new FrogTargetOverlay();
  private searchMatches?: Set<Block>;
  readonly kinetic = new KineticOverlay();
  kineticEnabled = false;
  highlightLevels: HighlightLevels = { dark: 1, bright: 1 };
  private highlightMembers?: Set<Block>;
  private linkedMembers?: Set<Block>;
  private efficiencyPage?: Callout[];
  private adjustableHighlight = false;
  private networkForeground = new NetworkForeground();
  private linkOverlay = new LinkOverlay();
  private linkMode: LinkMode = 'none';
  private staticBatches: {
    variant?: boolean;
    entity: boolean;
    batch: StaticBatch<StaticOwner>;
    mesh: THREE.Mesh;
    ghost: THREE.Mesh;
  }[] = [];
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  /** Only non-world markers are repainted on top of a highlighted network. */
  readonly annotations = new THREE.Group();
  camera = new THREE.PerspectiveCamera(45, 1, 0.05, 10000);
  controls: OrbitControls;
  group = new THREE.Group();
  batches: Batch[] = [];
  diagnostics = new Map<number, string[]>();
  blueprint?: Blueprint;
  slice: Slice = { axis: 1, layer: 0, mode: 'all' };
  private entityGroup = new THREE.Group();
  private entityMeshes: {
    meshes: THREE.Mesh[];
    ghosts: THREE.Mesh[];
    supports: Block['pos'][];
    ends?: Block[];
  }[] = [];
  entityNotes: string[] = [];
  private ghostScene = new THREE.Scene();
  private ghostComposer?: GhostComposer;
  private ghostGroup = new THREE.Group();
  private ghostMaterials = new Map<THREE.Material, THREE.Material>();
  ghostLayers = false;
  ghostOpacity = 0.12;
  private materials = new Map<string, THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>();
  private textures: THREE.Texture[] = [];
  private geometries = new Set<THREE.BufferGeometry>();
  private pendingMaterials = new Map<string, Promise<THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private hoverFrame = 0;
  private cancelHover() {
    cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = 0;
  }
  private stopNavigationBoost?: () => void;
  private networkOverlay = new NetworkOverlay();
  private glueOverlay = new GlueOverlay();
  private selection = new SelectionHighlight();
  readonly placementOutline = new OutlineLayer();
  private groupSelection = new SelectionHighlight();
  private selected?: Block;
  get selectedBlock() {
    return this.selected;
  }
  selectedPanelSlot?: string;
  private observer: ResizeObserver;
  private disposed = false;
  onPick: (b: Block | undefined, slot?: string) => void = () => {};
  /** A tool may consume a click, never a drag or the controls’ pointer cleanup. */
  consumeClick?: (e: PointerEvent) => boolean;
  regionClick?: (e: PointerEvent) => boolean;
  editClick?: (e: PointerEvent) => boolean;
  editNavigation = false;
  onCameraDraw = () => {};
  // Temporary scene decorations share the camera and depth pass, without
  // changing the player's selection or overwriting onCameraDraw.
  sceneOverlay?: { render(): void; dispose(): void; click?(event: PointerEvent, ray: THREE.Ray): boolean };
  /** After a new slice or a change of hidden blocks has been drawn. */
  onSlice = () => {};
  onSelectionPosition: (anchor: SelectionAnchor | undefined) => void = () => {};
  onContext: (b: Block | undefined, x: number, y: number) => void = () => {};
  visibility = new Visibility();
  private world?: Neighborhood;
  blockAt(pos: Block['pos']) {
    return this.world?.blockAt(pos);
  }
  onImpactHover: (hit?: { block: Block; impact: number; x: number; y: number }) => void = () => {};
  private pointerRay(x: number, y: number) {
    const rect = this.renderer.domElement.getBoundingClientRect(),
      ray = this.raycaster;
    ray.setFromCamera(
      this.pointer.set(((x - rect.left) / rect.width) * 2 - 1, (-(y - rect.top) / rect.height) * 2 + 1),
      this.camera
    );
    return ray;
  }
  walkBlockAt(x: number, y: number) {
    return this.walkHitAt(x, y)?.block;
  }
  walkHitAt(x: number, y: number) {
    return this.pick(x, y, true);
  }
  // A grid tile can be visible through the gaps in a shaft or motor. If the
  // ray hit no real surface, the occupied floor cell is still the edit target.
  editHitAt(x: number, y: number, floor?: Block['pos']) {
    const hit = this.walkHitAt(x, y);
    if (hit || !floor || !this.blueprint) return hit;
    const b = this.blockAt([floor[0], floor[1]+1, floor[2]]);
    if (!b || !visible(b.pos, this.slice) || this.visibility.hidden.has(b)) return;
    const state = this.blueprint.palette[b.state];
    if (!isAir(state) && !intentionallyInvisible(state)) return { block: b, point: undefined };
  }
  private pick(x: number, y: number, geometryOnly = false) {
    const ray = this.pointerRay(x, y);
    const mark = geometryOnly ? undefined : this.kinetic.actorAt(ray),
      priority = geometryOnly
        ? undefined
        : this.efficiencyPage
          ? // Pick the actual foreground surface first. Dim machines in gaps remain selectable.
            (this.networkForeground.pickDetail(ray) ?? this.kinetic.hit(ray.ray))
          : (mark ?? this.kinetic.hit(ray.ray) ?? this.networkForeground.pickDetail(ray)),
      hit = priority ? undefined : ray.intersectObjects(this.group.children, false)[0],
      batch = this.batches.find((b) => b.mesh === hit?.object);
    const block =
        priority?.block ??
        (batch && hit?.instanceId !== undefined
          ? batch.shown[hit.instanceId]
          : hit?.faceIndex != null
            ? this.staticBatches.find((b) => b.mesh === hit.object)?.batch.ownerAt(hit.faceIndex)?.block
            : undefined),
      point = priority?.point ?? hit?.point;
    return block
      ? {
          block,
          mark: !!mark,
          point,
          slot:
            point && this.blueprint
              ? pickedPanelSlot(this.blueprint.palette[block.state], block, point)
              : undefined,
        }
      : undefined;
  }
  private leaders: LeaderLayer;
  private panelTop?: number;
  private corner?: DOMRect;
  reserveOverlay(bottom?: number, corner?: DOMRect) {
    if (bottom === this.panelTop && corner?.left === this.corner?.left && corner?.bottom === this.corner?.bottom) return;
    this.panelTop = bottom;
    this.corner = corner;
    this.requestDraw();
  }
  private configureOutput() {
    // Three recreates WebGLBackground on restore. The scene intentionally has no
    // background of its own; all UI themes share this opaque viewport color.
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x151d25, 1);
  }
  constructor(private host: HTMLElement, renderer: THREE.WebGLRenderer, readonly textureSources = new TextureSources()) {
    this.renderer = renderer;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia('(pointer:coarse)').matches ? 1.5 : 2));
    this.configureOutput();
    this.leaders = new LeaderLayer(
      host,
      (b) => this.select(b, undefined, [], true, true),
      (parts) => {
        if (parts) this.groupSelection.selectBlocks(parts);
        else this.updateGroupOutline();
      },
      () => this.requestDraw(),
      () => {
        // Don't leave the previous page's outline and card over a newly chosen page.
        if (this.efficiencyPage?.some((item) => item.selected)) this.select();
        else this.requestDraw();
      }
    );
    host.append(this.renderer.domElement);
    this.scene.add(this.group, new THREE.HemisphereLight(0xe8f1ff, 0x646c75, 2.6));
    const light = new THREE.DirectionalLight(0xffefd8, 2);
    light.position.set(20, 40, 15);
    this.scene.add(light);
    const intent = new PointerIntent();
    this.selection.visible = false;
    this.scene.add(this.glueOverlay, this.entityGroup, this.annotations);
    this.annotations.add(
      this.kinetic.storageOutlines,
      this.frogTargetOverlay,
      this.selection,
      this.networkOverlay,
      this.linkOverlay
    );
    this.ghostScene.add(this.ghostGroup, new THREE.HemisphereLight(0xe8f1ff, 0x646c75, 2.6), light.clone());
    this.observer = new ResizeObserver(() => {
      const { width, height } = host.getBoundingClientRect();
      if (width < 1 || height < 1 || this.disposed) return;
      this.renderer.setSize(width, height);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.draw();
    });
    this.observer.observe(host);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.stopNavigationBoost = installNavigationBoost(
      this.renderer.domElement,
      this.controls,
      window,
      () => {
        intent.cancel();
      },
      this.leaders.root,
      () => {
        if (!this.editNavigation) return;
        // On large builds, use the orbit distance alone instead of adding
        // a geometry raycast to every wheel event.
        if (!this.blueprint || this.blueprint.blocks.length > 5000) return Infinity;
        const r = this.renderer.domElement.getBoundingClientRect();
        const hit = this.walkHitAt(r.left + r.width / 2, r.top + r.height / 2);
        return hit?.point ? this.camera.position.distanceTo(hit.point) : Infinity;
      }
    );
    this.controls.addEventListener('change', () => {
      this.onImpactHover();
      this.requestDraw();
    });
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      this.cancelHover();
      this.onImpactHover();
      intent.start(e);
      if (this.glueOverlay.highlight(-1)) this.draw();
    });
    for (const type of ['pointercancel', 'lostpointercapture'])
      this.renderer.domElement.addEventListener(type, () => intent.cancel());
    this.renderer.domElement.addEventListener('pointermove', (e) => {
      intent.move(e);
      if (!e.buttons && (this.glueOverlay.visible || this.kineticEnabled)) {
        this.cancelHover();
        this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = 0;
          this.hoverGlue(e.clientX, e.clientY);
          if (this.kineticEnabled) {
            const hit = this.kinetic.markerAt(this.pointerRay(e.clientX, e.clientY).ray);
            this.onImpactHover(hit && { block: hit.block, impact: hit.impact!, x: e.clientX, y: e.clientY });
          }
        });
      }
    });
    this.renderer.domElement.addEventListener('pointerleave', () => {
      this.cancelHover();
      this.onImpactHover();
      if (this.glueOverlay.highlight(-1)) this.draw();
    });
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      this.hoverGlue(e.clientX, e.clientY);
      if (!intent.release(e) || this.consumeClick?.(e) || this.regionClick?.(e)) return;
      if (this.sceneOverlay?.click?.(e, this.pointerRay(e.clientX, e.clientY).ray)) return;
      const pickingSource = this.kineticEnabled && this.kineticPlacing;
      if (!pickingSource && this.editClick?.(e)) return;
      if (e.button === 2 && this.multiPicked.length) {
        this.onContext(undefined, e.clientX, e.clientY);
        return;
      }
      const hit = this.pick(e.clientX, e.clientY);
      if (pickingSource && e.button === 0) {
        const k = this.kinetic.hit(this.pointerRay(e.clientX, e.clientY).ray);
        this.onKineticPlace(k?.block ?? hit?.block, k?.point);
        return;
      }
      if (e.button === 0 || e.button === 2) this.select(hit?.block, hit?.slot, [], true, hit?.mark);
      if (e.button === 2) {
        this.onContext(hit?.block, e.clientX, e.clientY);
      }
    });
    this.camera.position.set(12, 12, 12);
    this.controls.update();
  }
  private hoverGlue(x: number, y: number) {
    if (!this.glueOverlay.visible) return;
    if (this.glueOverlay.hover(this.pointerRay(x, y).ray)) this.draw();
  }
  captureImage(marks = true) {
    const overlays = [
        this.selection,
        this.groupSelection,
        this.glueOverlay,
        this.networkOverlay,
        this.kinetic,
        this.linkOverlay,
        this.frogTargetOverlay,
      ],
      visible = overlays.map((o) => o.visible);
    try {
      if (!marks) for (const overlay of overlays) overlay.visible = false;
      this.draw();
      // Copy immediately after rendering; no permanently preserved WebGL buffer.
      const source = this.renderer.domElement,
        out = document.createElement('canvas');
      out.width = source.width;
      out.height = source.height;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('浏览器无法生成图片');
      ctx.drawImage(source, 0, 0);
      if (marks && this.kinetic.visible && this.kinetic.mode === 'efficiency' && this.kinetic.callouts.length)
        ctx.drawImage(this.leaders.canvas, 0, 0, out.width, out.height);
      return out;
    } finally {
      overlays.forEach((o, i) => (o.visible = visible[i]));
      this.draw();
    }
  }
  private frame = 0;
  private suspended = false;
  suspendDrawing(suspended: boolean) {
    if (this.suspended && !suspended) this.configureOutput();
    this.suspended = suspended;
    if (suspended && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }
  private frameDepth = 0;
  /** Do not submit intermediate clears, camera restores or half-built selections to the GPU. */
  async displayFrame(update: () => Promise<void>) {
    this.frameDepth++;
    try {
      await update();
    } finally {
      if (--this.frameDepth === 0) this.draw();
    }
  }
  /** One draw per frame while the camera moves, however many events moved it. */
  requestDraw() {
    if (!this.frame && !this.suspended && !this.disposed)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
  }
  draw() {
    if (this.frameDepth || this.suspended) return;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    if (!this.disposed) {
      this.drawEfficiencyPage();
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      if (
        this.ghostLayers &&
        this.ghostOpacity > 0 &&
        this.ghostGroup.children.some(
          (m) => m.visible && (!(m instanceof THREE.InstancedMesh) || m.count > 0)
        )
      ) {
        if (this.ghostOpacity < 1) {
          this.ghostComposer ??= new GhostComposer(Math.min(4, this.renderer.capabilities.maxSamples));
          this.ghostComposer.render(
            this.renderer,
            this.scene,
            this.ghostScene,
            this.camera,
            this.ghostOpacity
          );
        } else {
          this.renderer.render(this.scene, this.camera);
          const clear = this.renderer.autoClear;
          try {
            this.renderer.autoClear = false;
            this.renderer.render(this.ghostScene, this.camera);
          } finally {
            this.renderer.autoClear = clear;
          }
        }
      } else
        this.networkForeground.drawBase(this.kinetic.storageOutlines.visible, () =>
          this.renderer.render(this.scene, this.camera)
        );
      this.networkForeground.render(
        this.renderer,
        this.camera,
        this.annotations,
        this.kinetic.storageOutlines.visible
      );
      this.networkOverlay.renderOutlines(this.renderer, this.camera);
      this.linkOverlay.renderOutlines(this.renderer, this.camera);
      this.kinetic.renderOver(this.renderer, this.camera);
      this.groupSelection.render(this.renderer, this.camera);
      this.selection.render(this.renderer, this.camera);
      this.placementOutline.render(this.renderer, this.camera);
      // Project floating controls before the tutorial measures their screen bounds.
      this.onCameraDraw();
      this.onSelectionPosition(
        this.selected
          ? selectionAnchor(
              this.selection.position.toArray(),
              this.camera,
              this.host.clientWidth,
              this.host.clientHeight,
              this.selection.scale.toArray()
            )
          : undefined
      );
      this.sceneOverlay?.render();
      this.kinetic.renderLabels(this.renderer, this.camera);
    }
  }
  // Explicit multi-selection is independent of inferred efficiency/kinetic groups.
  multiPicked: Block[] = [];
  selectMany(blocks: Block[]) {
    this.select();
    this.multiPicked = blocks;
    this.updateGroupOutline();
    this.requestDraw();
  }
  /** `group`: parts picked together with the block; `outline` also draws their common outline. */
  select(block?: Block, slot?: string, group: readonly Block[] = [], outline = true, mark = false) {
    this.multiPicked = [];
    if (block) this.leaders.followSelection();
    this.pickedMark = mark;
    if (block && this.blueprint && isCrusherGap(this.blueprint.palette[block.state]))
      block = wheelsBeside(this.blueprint, block, (pos) => this.world?.blockAt(pos))[0];
    this.selected = block;
    this.kinetic.focusGroup = block && group.length > 1 ? [...group] : [];
    this.outlineGroup = outline;
    const state = block && this.blueprint?.palette[block.state],
      slots = state?.name === 'create:factory_gauge' ? activePanelSlots(block!) : [];
    this.selectedPanelSlot = slot && slots.some((s) => s === slot) ? slot : slots[0];
    this.updateSelectionBox();
    this.updateNetworks();
    this.onPick(block, this.selectedPanelSlot);
    this.draw();
  }
  private outlineGroup = true;
  private pickedMark = false;
  /** The parts that belong with the selected one: picked together, or merged into one efficiency mark. */
  private updateGroupOutline() {
    const all = this.multiPicked.length
      ? this.multiPicked
      : !this.selected
        ? []
        : this.kinetic.focusGroup.length
          ? this.outlineGroup
            ? this.kinetic.focusGroup
            : []
          : this.kineticEnabled
            ? this.kinetic.efficiencyGroup(this.selected)
            : [];
    const shown = all.filter((b) => !this.visibility.hidden.has(b) && visible(b.pos, this.slice));
    this.groupSelection.selectBlocks(shown);
    // Picked as a whole (its mark, or a list entry): one contour, without a box around the part that stands for it.
    this.selection.merged = shown.length > 1 && (this.pickedMark || this.kinetic.focusGroup.length > 0);
  }
  private updateSelectionBox() {
    const block = this.selected,
      state = block && this.blueprint?.palette[block.state];
    if (block && state && /^minecraft:[a-z_]+_bed$/.test(state.name)) {
      this.selection.select(block.pos, [1, 9 / 16, 1]);
      return;
    }
    const shaft = state && this.kineticEnabled && thinShaft(state);
    if (shaft && block) {
      const size = block.pos.map((_, d) => (d === shaft.dim ? 1 : 2 * shaft.radius));
      this.selection.select(
        block.pos.map((n, d) => n + (1 - size[d]) / 2),
        size
      );
      return;
    }
    const box =
      state && block && this.selectedPanelSlot
        ? panelBounds(state, block, this.selectedPanelSlot)
        : undefined;
    this.selection.select(box ? box.min.toArray() : block?.pos, box?.getSize(new THREE.Vector3()).toArray());
  }
  private editGroups = new EditGroups<Part>();
  private attachments = new Set<THREE.BufferGeometry>();
  private resetLayers() {
    this.variantPlan.clear();
    this.variants = new Map();
    for (const parts of this.variantParts.values()) for (const p of parts) this.releaseGeometry(p.geometry);
    this.variantParts.clear();
    this.ctBlocks.clear();
    this.resources = undefined;
    this.kineticEnabled = false;
    this.kineticPlacing = false;
    this.searchMatches = undefined;
    this.linkMode = 'none';
    this.kinetic.reset();
    this.linkOverlay.reset();
    this.networkForeground.clear();
    this.networkOverlay.reset();
    this.entityGroup.clear();
    for (const entry of this.entityMeshes) for (const mesh of entry.ghosts) mesh.removeFromParent();
    for (const g of this.attachments) this.releaseGeometry(g);
    this.attachments.clear();
    this.entityMeshes = [];
    this.entityNotes = [];
    this.glueOverlay.reset();
    this.visibility.clear();
    this.world = undefined;
    this.diagnostics.clear();
    this.cancelHover();
    this.select();
  }
  private releaseGeometry(g: THREE.BufferGeometry) {
    this.geometries.delete(g);
    g.dispose();
  }
  clear() {
    this.resetLayers();
    this.editGroups = new EditGroups<Part>();
    this.ghostGroup.clear();
    for (const b of this.batches) {
      b.mesh.dispose();
      b.ghost.dispose();
    }
    this.group.clear();
    this.batches = [];
    for (const b of this.staticBatches) b.batch.dispose();
    this.staticBatches = [];
    for (const g of this.geometries) g.dispose();
    this.geometries.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    for (const m of this.ghostMaterials.values()) m.dispose();
    this.ghostMaterials.clear();
    for (const t of this.textures) t.dispose();
    this.textures = [];
    this.pendingMaterials = new Map();
    this.blueprint = undefined;
    this.renderer.renderLists.dispose();
    this.ghostComposer?.dispose();
    this.ghostComposer = undefined;
    this.draw();
  }
  private ghostMaterial(source: THREE.Material) {
    let m = this.ghostMaterials.get(source);
    if (!m) {
      m = source.clone();
      applyGhostOpacity(m, source, this.ghostOpacity);
      this.ghostMaterials.set(source, m);
    }
    return m;
  }
  private async surfaceMaterial(
    surface: Surface,
    res: Resources,
    notes: Set<string>,
    tint = surface.color ?? 0xffffff
  ) {
    const mat = await this.material(
      surface.texture,
      res,
      tint,
      notes,
      surface.translucent,
      surface.opacity,
      surface.emissive,
      surface.unlit,
      surface.frontOnly
    );
    if ((surface.label || surface.valueLabel) && !mat.map) {
      const texture = new THREE.CanvasTexture(
        surface.valueLabel ? valueCanvas(surface.valueLabel) : signCanvas(surface.label!)
      );
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      this.textures.push(texture);
      mat.map = texture;
      mat.side = THREE.FrontSide;
      mat.needsUpdate = true;
    }
    return mat;
  }
  async selectionTexture(res: Resources, highlight: boolean) {
    const path =
      'assets/create/textures/special/' + (highlight ? 'highlighted_checkerboard' : 'checkerboard') + '.png';
    if (!res.files.has(path)) return;
    const { map } = await this.material(path, res, 0xffffff, new Set(), true, 1, false, true);
    if (map) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.needsUpdate = true;
    }
    return map;
  }

  private async material(
    path: string,
    res: Resources,
    tint: number,
    notes: Set<string>,
    translucent = false,
    opacity = 1,
    emissive = false,
    unlit = false,
    frontOnly = false
  ) {
    const key = [path, tint, translucent, opacity, emissive, unlit, frontOnly].join(':');
    let mat = this.materials.get(key);
    if (mat) {
      if (!path.startsWith('__') && !res.files.has(path)) notes.add(`缺少贴图：${path}`);
      return mat;
    }
    const pending = this.pendingMaterials;
    const existing = pending.get(key);
    if (existing) return existing;
    const task = (async () => {
      // Fully opaque textures skip the alpha test, so the GPU can reject hidden pixels before shading them.
      let map: THREE.Texture | undefined,
        alphaTest = 0.1;
      const bytes = res.files.get(path);
      if (bytes) {
        try {
          if (res.files.has(path + '.mcmeta')) notes.add('动态贴图仅显示第一帧。');
          const { source, cutout } = await this.textureSources.read(res, path, bytes);
          map = new THREE.Texture(source);
          map.colorSpace = THREE.SRGBColorSpace;
          // Preserve pixel art up close and blend prefiltered levels when texels shrink.
          map.magFilter = THREE.NearestFilter;
          // Averaging cutout alpha can fill distant window openings at our 0.1 alpha threshold.
          if (!cutout) alphaTest = 0;
          const filterDistance = !cutout || /factory_panel_(?:dotted_)?connections[.]png$/.test(path);
          map.minFilter = filterDistance ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
          map.generateMipmaps = filterDistance;
          map.needsUpdate = true;
        } catch {
          notes.add(`贴图读取失败：${path}`);
        }
      } else if (!path.startsWith('__')) notes.add(`缺少贴图：${path}`);
      if (this.pendingMaterials !== pending) {
        map?.dispose();
        throw new Error('已切换蓝图');
      }
      if (map) this.textures.push(map);
      const options = {
        map: map ?? null,
        color: map || path.startsWith('__') ? tint : 0xff34cb,
        side: frontOnly ? THREE.FrontSide : THREE.DoubleSide,
        alphaTest,
        transparent: translucent,
        depthWrite: !translucent,
        opacity,
        emissive: emissive ? 0xffffff : 0,
        emissiveMap: emissive ? (map ?? null) : null,
      };
      mat = unlit
        ? new THREE.MeshBasicMaterial({
            map: options.map,
            color: options.color,
            side: options.side,
            alphaTest,
            transparent: translucent,
            depthWrite: !translucent,
            opacity,
          })
        : new THREE.MeshLambertMaterial(options);
      this.materials.set(key, mat);
      return mat;
    })();
    pending.set(key, task);
    try {
      return await task;
    } finally {
      pending.delete(key);
    }
  }
  /** The editor borrows these materials until the next load and owns its geometry. */
  async previewParts(
    state: State,
    res: Resources,
    context: { block: Block; world: Neighborhood } | { nbt?: Block['nbt'] }
  ) {
    const display = res.displayState(state);
    const sample = 'world' in context ? context : isolatedPreview(display, context.nbt);
    const parts = await this.parts(
      display,
      res,
      new Set(),
      sample.block,
      sample.world,
      sample.world,
      'world' in context ? 'group' : 'single'
    );
    for (const part of parts) this.geometries.delete(part.geometry);
    return parts;
  }
  private async parts(
    state: State,
    res: Resources,
    notes: Set<string>,
    block?: Block,
    ctWorld = this.world,
    world = this.world,
    preview?: 'single' | 'group'
  ): Promise<Part[]> {
    const out: (Part & { cullface?: string })[] = [];
    for (const note of componentNotes(state)) notes.add(note);
    if (hasCT(state, res))
      notes.add('连接纹理取自已加载资源，按仍然显示的相邻方块连接；隐藏或剖切后会重新判断。');
    if (isPipeModel(state))
      notes.add('管口和接头按保存的开口方向与邻接方块拼装；不重新计算管路，不显示管内流体或额外支架。');
    const surfaces = blockSurfaces(state, res, notes, block, world, ctWorld);
    for (const surface of surfaces) {
      let tint = surface.color ?? 0xffffff;
      if (surface.tinted) {
        notes.add('染色采用固定预览颜色，未读取生物群系。');
        if (surface.color === undefined)
          tint =
            state.name === 'minecraft:redstone_wire'
              ? new THREE.Color()
                  .setRGB(0.3 + (0.7 * Number(state.properties.power ?? 0)) / 15, 0.03, 0.01)
                  .getHex()
              : 0x8fbc65;
      }
      out.push({
        geometry: surface.geometry,
        hideAgainst: surface.hideAgainst,
        material: await this.surfaceMaterial(surface, res, notes, tint),
      });
      if (preview) out[out.length - 1].cullface = surface.cullface;
    }
    if (!out.length && !intentionallyInvisible(state)) {
      const reason = res.versionIssue(state);
      notes.add(reason ?? '模型不可用，显示紫色占位体。');
      const geometry = new THREE.BoxGeometry(0.92, 0.92, 0.92);
      geometry.translate(0.5, 0.5, 0.5);
      const material = await this.material(
        reason ? '__version_placeholder__' : '__placeholder__',
        res,
        reason ? 0x359bed : 0xff34cb,
        notes,
        !!reason,
        reason ? 0.65 : 1
      );
      out.push({ geometry, material });
    }
    if (preview) preparePreviewFaces(out, preview === 'group' ? block : undefined, world);
    const grouped = new Map<
      string,
      { material: THREE.Material; hideAgainst?: number[]; list: THREE.BufferGeometry[] }
    >();
    for (const part of out) {
      const key = part.material.uuid + ':' + (part.hideAgainst?.join(',') ?? '');
      const group = grouped.get(key) ?? { material: part.material, hideAgainst: part.hideAgainst, list: [] };
      group.list.push(part.geometry);
      grouped.set(key, group);
    }
    return [...grouped.values()].map(({ material, hideAgainst, list }) => {
      const geometry = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!geometry) throw Error('方块模型无法合并');
      this.geometries.add(geometry);
      return { geometry, material, hideAgainst };
    });
  }
  private modelIdentity(s: State, b: Block) {
    const world = this.world!,
      res = this.resources!;
    const display = horizontalDisplayState(s, b, world);
    const connected = hasCT(s, res) || isStainedGlass(s);
    const signature =
      connected ||
      isPipeModel(s) ||
      isFluid(s) ||
      s.properties.waterlogged === 'true' ||
      hasAdjacentComponents(s)
        ? world.signature(b.pos)
        : undefined;
    const global = isMultiblock(s);
    const key =
      renderKey(s, b) +
      (s.name === 'create:steam_engine' ? ':engine:' + (engineShaft(s, b, world)?.axis ?? 'none') : '') +
      (display === s ? '' : JSON.stringify(display.properties)) +
      (signature ? ':' + signature : '') +
      (global ? ':' + multiblockSignature(b, world) : '');
    return { key, global, connected: connected ? signature : undefined };
  }
  private rebuilt = 0;
  private materialLimit = 0;
  async load(bp: Blueprint, res: Resources, progress: (text: string) => void, edit = false) {
    // A resource import can mutate Resources in place. Reuse requires an explicit edit,
    // never just a matching Resources reference.
    // Bound retained textures from earlier revisions during long editing sessions.
    const patch =
      edit && this.resources === res && !!this.blueprint && this.materials.size <= this.materialLimit;
    if (patch) this.resetLayers();
    else {
      this.clear();
      // Preserve the rule identity for local graph reads across edits only.
      this.kinetic.isPackageId = res.isPackageId;
      this.kinetic.conduction = (state, face) =>
        res.conduction(state, face) ??
        builtinConduction(state, face) ??
        fullCube(modelBoxes(res, state), state);
      this.kinetic.collisionBoxes = (state) => modelBoxes(res, state);
      this.kinetic.solidSide = (state, face) =>
        res.solidSide(state, face) ?? solidSide(state, face, (s) => modelBoxes(res, s));
    }
    this.visibility.clear();
    this.world = new Neighborhood(bp);
    this.blueprint = bp;
    this.glueOverlay.setRegions(bp.glue ?? []);
    this.networkOverlay.load(bp);
    this.linkOverlay.load(
      bp, this.world, () => this.kinetic.ensureTransport(bp), res.isPackageId,
      () => this.kinetic.analysis.signals(bp).levels
    );
    this.resources = res;
    let since = performance.now();
    const { groups, connected, dirty, built } = await this.editGroups.update(
      this.world,
      (s, b) => this.modelIdentity(s, b),
      async (state, b, notes, i, total) => {
        if (performance.now() - since > 16) {
          progress(patch ? '正在更新方块…' : `正在显示方块种类 ${i} / ${total}`);
          await new Promise((r) => setTimeout(r, 0));
          since = performance.now();
        }
        return this.parts(state, res, notes, b);
      },
      (p) => this.releaseGeometry(p.geometry)
    );
    this.rebuilt = built;
    this.ctBlocks = connected;
    const budget = new StaticBudget();
    if (patch) {
      this.dropBatches((b) => !!b.variant || !!b.entity || dirty.has(b.mesh.material as THREE.Material));
      const world = this.world;
      // Materialized revisions have new block identities even where geometry is identical.
      for (const batch of this.batches) batch.all = batch.all.map((b) => world.blockAt(b.pos)!);
      for (const { batch } of this.staticBatches) {
        budget.remaining -= batch.solid.getAttribute('position').count;
        batch.forEachOwner((o) => {
          if (o.block) o.block = world.blockAt(o.block.pos)!;
        });
      }
    }
    const combined = new GeometryBatches<THREE.Material>();
    for (const { parts, blocks, notes } of groups.values()) {
      const index = blocks[0].state;
      this.diagnostics.set(index, [...new Set([...(this.diagnostics.get(index) ?? []), ...notes])]);
      for (const p of parts)
        if (dirty.has(p.material))
          combined.add(p.geometry, p.material, p.material.uuid, blocks, p.hideAgainst);
    }
    this.addBatches(combined, budget);
    const entityNotes = new Set<string>();
    const entityPieces = new Map<THREE.Material, StaticPiece<StaticOwner>[]>();
    const addAttachment = async (surfaces: Surface[], supports: Block['pos'][]) => {
      const grouped = new Map<THREE.Material, THREE.BufferGeometry[]>();
      for (const p of surfaces) {
        const mat = await this.surfaceMaterial(p, res, entityNotes);
        const list = grouped.get(mat) ?? [];
        list.push(p.geometry);
        grouped.set(mat, list);
      }
      const meshes: THREE.Mesh[] = [],
        ghosts: THREE.Mesh[] = [];
      for (const [mat, list] of grouped) {
        const g = mergeGeometries(list, false);
        list.forEach((p) => p.dispose());
        if (!g) throw Error('实体模型无法合并');
        this.attachments.add(g);
        if (!mat.transparent) {
          const pieces = entityPieces.get(mat) ?? [];
          pieces.push({ geometry: g, owner: { supports } });
          entityPieces.set(mat, pieces);
          continue;
        }
        const mesh = new THREE.Mesh(g, mat),
          ghost = new THREE.Mesh(g, this.ghostMaterial(mat));
        ghost.renderOrder = 1;
        this.entityGroup.add(mesh);
        this.ghostGroup.add(ghost);
        meshes.push(mesh);
        ghosts.push(ghost);
      }
      if (meshes.length) this.entityMeshes.push({ meshes, ghosts, supports });
    };
    for (const entity of entitySurfaces(bp, res, entityNotes))
      await addAttachment(entity.surfaces, entity.supports);
    for (const path of factoryPathSurfaces(bp, this.links, res, entityNotes)) {
      for (const p of path.surfaces) {
        const material = await this.material(
          p.texture,
          res,
          p.color ?? 0xffffff,
          entityNotes,
          p.translucent,
          p.opacity,
          p.emissive,
          p.unlit
        );
        this.attachments.add(p.geometry);
        const pieces = entityPieces.get(material) ?? [];
        pieces.push({
          geometry: p.geometry,
          owner: { supports: path.ends.map((b) => b.pos), ends: path.ends },
        });
        entityPieces.set(material, pieces);
      }
    }
    for (const [material, pieces] of entityPieces) {
      if (budget.take(pieces)) {
        this.addStatic(pieces, material, true);
      } else
        for (const p of pieces) {
          const mesh = new THREE.Mesh(p.geometry, material),
            ghost = new THREE.Mesh(p.geometry, this.ghostMaterial(material));
          ghost.renderOrder = 1;
          this.entityGroup.add(mesh);
          this.ghostGroup.add(ghost);
          this.entityMeshes.push({
            meshes: [mesh],
            ghosts: [ghost],
            supports: p.owner.supports!,
            ends: p.owner.ends,
          });
        }
    }
    if (bp.glue?.length) {
      const path = 'assets/create/textures/special/glue.png';
      if (res.files.has(path)) {
        const material = await this.material(path, res, 0xffffff, entityNotes, true, 1, false, true);
        if (material.map) {
          material.map.wrapS = material.map.wrapT = THREE.RepeatWrapping;
          this.glueOverlay.setTexture(material.map);
        }
      } else entityNotes.add('缺少 Create 强力胶面纹理；仍可显示区域边框。');
    }
    this.entityNotes = [...entityNotes];
    if (patch) return;
    this.materialLimit = this.materials.size + 128;
    // The caller applies the final layer once after restoring hidden blocks and the camera.
    this.view('home');
  }
  private addBatches(combined: GeometryBatches<THREE.Material>, budget: StaticBudget, variant = false) {
    const mergedParts = new Set<(typeof combined.entries)[number]>(),
      byMaterial = new Map<THREE.Material, typeof combined.entries>();
    for (const part of combined.entries)
      if (!part.material.transparent) {
        const list = byMaterial.get(part.material) ?? [];
        list.push(part);
        byMaterial.set(part.material, list);
      }
    // Prefer inexpensive combinations; huge or already instanced groups stay instanced.
    for (const [material, parts] of [...byMaterial].sort(
      (a, b) =>
        a[1].reduce((n, p) => n + p.geometry.getAttribute('position').count * p.all.length, 0) -
        b[1].reduce((n, p) => n + p.geometry.getAttribute('position').count * p.all.length, 0)
    )) {
      if (parts.length < 2) continue;
      const pieces: StaticPiece<StaticOwner>[] = parts.flatMap((p) =>
        p.all.map((block) => ({
          geometry: p.geometry,
          position: block.pos,
          owner: { block, hideAgainst: p.hideAgainst },
        }))
      );
      if (!budget.take(pieces)) continue;
      this.addStatic(pieces, material, false, variant);
      parts.forEach((p) => mergedParts.add(p));
    }
    for (const part of combined.entries) {
      if (mergedParts.has(part)) continue;
      const geometry = withVertexColors(variant ? part.geometry.clone() : part.geometry);
      this.geometries.add(geometry);
      const mesh = new THREE.InstancedMesh(geometry, part.material, part.all.length),
        ghost = new THREE.InstancedMesh(geometry, this.ghostMaterial(part.material), part.all.length);
      ghost.renderOrder = 1;
      ghost.count = 0;
      ghost.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.ghostGroup.add(ghost);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      this.batches.push({
        variant,
        mesh,
        ghost,
        all: part.all,
        shown: [],
        ghostShown: [],
        hideAgainst: part.hideAgainst,
      });
    }
  }
  private resources?: Resources;
  /** Blocks with connected textures and the neighbours they were loaded with. */
  private ctBlocks = new Map<Block, string>();
  /** Blocks drawn with textures connected to what is still shown, instead of the ones they were loaded with. */
  private variants = new Map<Block, string>();
  private variantParts = new Map<string, Part[]>();
  private variantPlan = new SceneVariants();
  setDisplayStates(states: ReadonlyMap<Block, State>) {
    if (this.variantPlan.preview(states)) void this.refreshConnected();
  }
  private ownDraw(block: Block, variant: boolean | undefined) {
    if (this.variants.get(block)?.startsWith('swap:')) return !!variant;
    if (this.variants.has(block))
      return variant ? visible(block.pos, this.slice) : !visible(block.pos, this.slice);
    return !variant;
  }
  /** Connected textures follow the blocks that are shown: a face uncovered by hiding or slicing connects like an open one. */
  private async refreshConnected() {
    const bp = this.blueprint,
      world = this.world,
      res = this.resources;
    if (!bp || !world || !res) return;
    const { shown, next, stateOf, stale } = this.variantPlan.plan(
      bp,
      world,
      this.ctBlocks,
      this.slice,
      this.visibility.hidden
    );
    if (next.size === this.variants.size && [...next].every(([b, k]) => this.variants.get(b) === k)) return;
    const byKey = new Map<string, Block[]>();
    for (const [b, k] of next) {
      const list = byKey.get(k);
      if (list) list.push(b);
      else byKey.set(k, [b]);
    }
    const combined = new GeometryBatches<THREE.Material>();
    let since = performance.now();
    for (const [key, blocks] of byKey) {
      let parts = this.variantParts.get(key);
      if (!parts) {
        const made = await this.parts(
          stateOf.get(key) ?? bp.palette[blocks[0].state],
          res,
          new Set(),
          blocks[0],
          shown
        );
        if (stale()) {
          for (const p of made) {
            this.geometries.delete(p.geometry);
            p.geometry.dispose();
          }
          return;
        }
        this.variantParts.set(key, (parts = made));
      }
      for (const p of parts) combined.add(p.geometry, p.material, p.material.uuid, blocks, p.hideAgainst);
      if (performance.now() - since > 12) {
        await new Promise((r) => setTimeout(r, 0));
        since = performance.now();
        if (stale()) return;
      }
    }
    this.dropVariants();
    this.variants = next;
    if (next.size) this.addBatches(combined, new StaticBudget(), true);
    this.placeBatches();
    this.updateNetworks();
    this.draw();
    // Geometries stay cached for the next change, within bounds.
    if (this.variantParts.size > 4000)
      for (const [key, parts] of this.variantParts)
        if (!byKey.has(key)) {
          for (const p of parts) {
            this.geometries.delete(p.geometry);
            p.geometry.dispose();
          }
          this.variantParts.delete(key);
        }
  }
  private dropVariants() {
    this.dropBatches((b) => !!b.variant);
    this.variants = new Map();
  }
  private dropBatches(drop: (b: { variant?: boolean; entity?: boolean; mesh: THREE.Mesh }) => boolean) {
    for (const b of this.batches)
      if (drop(b)) {
        this.geometries.delete(b.mesh.geometry);
        b.mesh.geometry.dispose();
        for (const m of [b.mesh, b.ghost]) {
          m.removeFromParent();
          m.dispose();
        }
        this.networkForeground.forget(b.mesh);
      }
    for (const b of this.staticBatches)
      if (drop(b)) {
        b.mesh.removeFromParent();
        b.ghost.removeFromParent();
        this.networkForeground.forget(b.mesh);
        b.batch.dispose();
      }
    this.batches = this.batches.filter((b) => !drop(b));
    this.staticBatches = this.staticBatches.filter((b) => !drop(b));
  }
  private addStatic(
    pieces: StaticPiece<StaticOwner>[],
    material: THREE.Material,
    entity: boolean,
    variant = false
  ) {
    const batch = new StaticBatch(pieces),
      mesh = new THREE.Mesh(batch.solid, material),
      ghost = new THREE.Mesh(batch.ghost, this.ghostMaterial(material));
    ghost.renderOrder = 1;
    (entity ? this.entityGroup : this.group).add(mesh);
    this.ghostGroup.add(ghost);
    this.staticBatches.push({ variant, entity, batch, mesh, ghost });
  }
  private placeBatches() {
    const slice = this.slice,
      m = new THREE.Matrix4();
    for (const b of this.batches) {
      // Retained batches have identical ordered positions. Full visibility needs
      // only the current revision's pick targets, not another matrix upload.
      if (
        slice.mode === 'all' &&
        !this.visibility.hidden.size &&
        !this.variants.size &&
        !b.variant &&
        !b.hideAgainst &&
        b.shown.length === b.all.length &&
        !b.ghost.count
      ) {
        b.shown = b.all;
        continue;
      }
      const result = sliceBatches(
        this.variants.size ? b.all.filter((x) => this.ownDraw(x, b.variant)) : b.all,
        slice,
        this.visibility.hidden,
        this.world,
        b.hideAgainst
      );
      b.shown = result.solid;
      b.ghostShown = this.ghostLayers && this.ghostOpacity > 0 ? result.ghost : [];
      for (const [mesh, blocks] of [
        [b.mesh, result.solid],
        [b.ghost, b.ghostShown],
      ] as const) {
        mesh.count = blocks.length;
        blocks.forEach((block, i) => mesh.setMatrixAt(i, m.makeTranslation(...block.pos)));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }
    for (const b of this.staticBatches) {
      b.batch.update((owner) => {
        let show: 0 | 1 | 2 = 0;
        if (owner.ends) show = pathDisposition(owner.ends, slice, this.visibility.hidden);
        else if (owner.block)
          show =
            this.variants.size && !this.ownDraw(owner.block, b.variant)
              ? 0
              : blockDisposition(owner.block, slice, this.visibility.hidden, this.world, owner.hideAgainst);
        else show = entityDisposition(owner.supports!, slice, this.visibility.hidden, this.world);
        return show === 2 && (!this.ghostLayers || this.ghostOpacity === 0) ? 0 : show;
      });
      b.mesh.visible = b.batch.solid.drawRange.count > 0;
      b.ghost.visible = b.batch.ghost.drawRange.count > 0;
    }
  }
  setSlice(slice: Slice) {
    this.slice = slice;
    this.variantPlan.cut(() => void this.refreshConnected());
    this.placeBatches();
    for (const b of this.entityMeshes) {
      const disposition = b.ends
        ? pathDisposition(b.ends, slice, this.visibility.hidden)
        : entityDisposition(b.supports, slice, this.visibility.hidden, this.world);
      b.meshes.forEach((m) => (m.visible = disposition === 1));
      b.ghosts.forEach((m) => (m.visible = this.ghostLayers && this.ghostOpacity > 0 && disposition === 2));
    }
    if (this.selected && (!visible(this.selected.pos, slice) || this.visibility.hidden.has(this.selected)))
      this.select();
    this.updateNetworks();
    this.draw();
    this.onSlice();
  }
  setGhostOpacity(value: number) {
    const previous = this.ghostOpacity;
    if (previous === ghostOpacity(value)) return;
    this.ghostOpacity = ghostOpacity(value);
    for (const [source, target] of this.ghostMaterials) applyGhostOpacity(target, source, this.ghostOpacity);
    if ((previous === 0) !== (this.ghostOpacity === 0)) this.setSlice(this.slice);
    else this.draw();
  }
  setGhostLayers(on: boolean) {
    if (this.ghostLayers === on) return;
    this.ghostLayers = on;
    this.setSlice(this.slice);
  }
  get networks() {
    return this.networkOverlay.networks;
  }
  get networksVisible() {
    return this.networkOverlay.enabled;
  }
  get searchHighlighted() {
    return this.searchMatches !== undefined;
  }
  setSearchHighlights(blocks: Block[]) {
    if (!blocks.length && !this.searchMatches) return false;
    this.searchMatches = blocks.length ? new Set(blocks) : undefined;
    this.updateNetworks();
    this.draw();
    return true;
  }
  private updateNetworks() {
    this.onImpactHover();
    this.frogTargetOverlay.update(this.selected, this.world, this.slice, this.visibility.hidden);
    const mode = this.searchMatches ? 'none' : this.linkMode;
    this.networkOverlay.enabled = mode === 'storage' || mode === 'all';
    this.networkOverlay.update(this.selected, this.slice, this.visibility.hidden, this.selectedPanelSlot);
    this.linkOverlay.mode = mode;
    this.linkOverlay.update(
      this.selected,
      this.slice,
      this.visibility.hidden,
      this.selectedPanelSlot,
      !this.searchMatches
    );
    const kineticMembers = this.kinetic.update(
      this.blueprint,
      this.kineticEnabled,
      this.selected,
      this.slice,
      this.visibility.hidden,
      true
    );
    this.updateGroupOutline();
    let members: Set<Block> | undefined;
    if (mode !== 'none') {
      members = emphasizedBlocks(this.networks, this.selected, this.networksVisible, this.selectedPanelSlot);
      const linked = linkBlocks(linksForSelection(this.links, this.selected, mode, this.selectedPanelSlot));
      if (linked.size) members = new Set([...(members ?? []), ...linked]);
      if (mode.startsWith('postal') && this.selected) members = new Set([...(members ?? []), this.selected]);
      if (!members?.size) members = undefined;
    }
    this.linkedMembers = members;
    this.efficiencyPage = undefined;
    // Page membership depends on the current camera and viewport, resolved just before the 3D pass.
    if (!this.kineticEnabled || this.kinetic.mode !== 'efficiency' || !this.kinetic.callouts.length)
      this.setNetworkHighlight(kineticMembers);
  }
  private drawEfficiencyPage() {
    const o = this.kinetic;
    const items = this.kineticEnabled && o.mode === 'efficiency' ? o.callouts : undefined;
    if (items?.length) this.camera.updateMatrixWorld();
    const canvas = this.renderer.domElement;
    const bounds = items?.length && (this.corner || this.panelTop !== undefined)
      ? canvas.getBoundingClientRect()
      : undefined;
    const page = this.leaders.render(
      items,
      this.camera,
      canvas.clientWidth,
      canvas.clientHeight,
      this.renderer.getPixelRatio(),
      this.selected,
      bounds && {
        bottom: this.panelTop === undefined ? undefined : this.panelTop - bounds.top,
        corner: this.corner && { left: this.corner.left - bounds.left, bottom: this.corner.bottom - bounds.top }
      }
    );
    if (!page || page === this.efficiencyPage) return;
    this.efficiencyPage = page;
    this.setNetworkHighlight(
      this.blueprint && efficiencyHighlight(o, this.blueprint, this.slice, this.visibility.hidden, page)
    );
  }
  private setNetworkHighlight(kineticMembers?: Set<Block>) {
    let members = this.linkedMembers;
    if (kineticMembers) members = members ? new Set([...members, ...kineticMembers]) : kineticMembers;
    this.highlightMembers = this.searchMatches ?? members;
    this.adjustableHighlight = !!(this.searchMatches || kineticMembers);
    this.applyHighlight();
    // Foreground members share a depth buffer: a vault must occlude equipment
    // behind it even when every connected route is highlighted at once.
    this.networkForeground.update(this.highlightMembers, this.batches, this.staticBatches);
  }
  private applyHighlight() {
    const { background, member, priority } = highlightTones(
      this.adjustableHighlight ? this.highlightLevels : { dark: 1, bright: 1 }
    );
    const members = this.highlightMembers;
    this.networkForeground.setAppearance(priority, member);
    for (const b of this.batches) {
      tintInstances(b.mesh, b.shown, members, background, member);
      tintInstances(b.ghost, b.ghostShown, members, background, member);
    }
    for (const b of this.staticBatches) {
      b.batch.setBrightness(
        members ? (owner) => networkBrightness(owner.block, members, background, member) : undefined
      );
      if (b.batch.solid.hasAttribute('color')) {
        enableVertexColors(b.mesh);
        enableVertexColors(b.ghost);
      }
    }
    // Materials are shared: a batch made after the last highlight still needs colours for one that reads them.
    for (const b of this.staticBatches)
      if ((b.mesh.material as THREE.Material).vertexColors && !b.batch.solid.hasAttribute('color'))
        b.batch.setBrightness(() => 1);
    for (const b of this.entityMeshes)
      for (const mesh of [...b.meshes, ...b.ghosts]) tintEntity(mesh, !!members, background);
  }
  setHighlightLevel(key: keyof HighlightLevels, level: number) {
    const value = Math.max(0, Math.min(1, level));
    if (!Number.isFinite(value) || value === this.highlightLevels[key]) return;
    this.highlightLevels[key] = value;
    if (this.adjustableHighlight) {
      this.applyHighlight();
      this.draw();
    }
  }
  setKineticEnabled(on: boolean) {
    this.kineticEnabled = on;
    this.updateSelectionBox();
    this.updateNetworks();
    this.draw();
  }

  get kineticPlacing() {
    return this.kinetic.placing;
  }
  set kineticPlacing(on: boolean) {
    if (on === this.kinetic.placing) return;
    this.kinetic.placing = on;
    if (this.kineticEnabled) {
      this.updateNetworks();
      this.draw();
    }
  }
  onKineticPlace: (block: Block | undefined, point?: THREE.Vector3) => void = () => {};
  setKineticSimulation(sim?: KineticSimulation) {
    this.kinetic.simulation = sim;
    this.updateNetworks();
    this.draw();
  }
  setKineticMode(mode: KineticMode) {
    if (mode === this.kinetic.mode) return;
    this.kinetic.mode = mode;
    this.kinetic.placing = false;
    this.updateSelectionBox();
    this.updateNetworks();
    this.draw();
  }
  setNetworkDisplayed(mode: NetworkListMode, numbers: number[], on: boolean) {
    const hidden = this.kinetic.hiddenNetworks[mode];
    for (const number of numbers) {
      if (on) hidden.delete(number);
      else hidden.add(number);
    }
    this.updateNetworks();
    this.draw();
  }
  setStructureDisplayed(structure: DynamicStructure, on: boolean) {
    if (on) this.kinetic.displayed.add(structure);
    else this.kinetic.displayed.delete(structure);
    this.updateNetworks();
    this.draw();
  }
  setStructureAssembled(structure: DynamicStructure, on: boolean) {
    this.kinetic.setAssembled(structure, on);
    this.updateNetworks();
    this.draw();
  }
  setKineticOption(key: keyof KineticOptions, on: boolean) {
    this.kinetic.options[key] = on;
    this.updateNetworks();
    this.draw();
  }
  get neighborhood() {
    return this.world;
  }
  postalFor(block: Block, slot?: string) {
    return this.linkOverlay.postalFor(block, slot);
  }
  get postalReport() {
    return this.linkOverlay.report;
  }
  get postalEndpoints() {
    return this.linkOverlay.endpoints;
  }
  get links() {
    return this.linkOverlay.links;
  }
  get linkWarnings() {
    return this.linkOverlay.warnings;
  }
  get connectionsMode() {
    return this.linkMode;
  }
  setConnectionsMode(mode: LinkMode) {
    this.linkMode = mode;
    this.updateNetworks();
    this.draw();
  }
  setNetworksVisible(on: boolean) {
    this.setConnectionsMode(on ? 'storage' : 'none');
  }
  get glueVisible() {
    return this.glueOverlay.visible;
  }
  setGlueVisible(on: boolean) {
    this.glueOverlay.setEnabled(on);
    this.draw();
  }
  view(view: string) {
    const bp = this.blueprint;
    const built = bp?.fromScratch && bp.blocks.length ? machineBounds(bp) : undefined;
    const size = built?.size ?? bp?.size ?? [8, 8, 8];
    const center = new THREE.Vector3(...(size.map((v) => v / 2) as [number, number, number]));
    if (built) center.add(new THREE.Vector3(...built.min));
    const distance =
      (Math.max(...size, bp?.fromScratch && !built ? 9 : built ? 2.5 : 4) * 1.8) / Math.min(this.camera.aspect, 1);
    this.camera.up.set(0, 1, 0);
    const dir =
      view === 'top'
        ? new THREE.Vector3(0, 1, 0.0001)
        : view === 'front'
          ? new THREE.Vector3(0, 0, -1)
          : view === 'side'
            ? new THREE.Vector3(1, 0, 0)
            : new THREE.Vector3(1, 0.85, 1);
    this.camera.position.copy(center).addScaledVector(dir.normalize(), distance);
    this.camera.far = Math.max(1000, distance * 10);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.draw();
  }
  focusDistance = 9;
  focus() {
    if (this.selected) {
      let target = this.selection.position.clone().addScaledVector(this.selection.scale, 0.5),
        distance = this.focusDistance;
      // Parts picked together: the camera backs off until all of them fit.
      if (this.kinetic.focusGroup.length) {
        const box = new THREE.Box3();
        for (const b of this.kinetic.focusGroup)
          box
            .expandByPoint(new THREE.Vector3(...b.pos))
            .expandByPoint(new THREE.Vector3(...b.pos).addScalar(1));
        target = box.getCenter(new THREE.Vector3());
        const half = THREE.MathUtils.degToRad(this.camera.fov / 2);
        distance = Math.max(
          distance,
          (box.getSize(new THREE.Vector3()).length() /
            2 /
            Math.sin(Math.atan(Math.tan(half) * Math.min(1, this.camera.aspect)))) *
            1.1
        );
      }
      const delta = this.camera.position.clone().sub(this.controls.target);
      if (delta.lengthSq() < 1e-10) delta.set(1, 0.85, 1);
      delta.normalize().multiplyScalar(distance);
      this.controls.target.copy(target);
      this.camera.position.copy(target).add(delta);
      this.controls.update();
      this.draw();
    }
  }
  async benchmark() {
    const position = this.camera.position.clone(),
      target = this.controls.target.clone(),
      enabled = this.controls.enabled,
      samples: number[] = [],
      cpu: number[] = [];
    this.controls.enabled = false;
    let previous = 0;
    try {
      for (let i = 0; i < 110; i++) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame((now) => {
            if (i >= 20 && previous) samples.push(now - previous);
            previous = now;
            const start = performance.now();
            const delta = this.camera.position
              .clone()
              .sub(target)
              .applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.025);
            this.camera.position.copy(target).add(delta);
            this.controls.update();
            if (i >= 20) cpu.push(performance.now() - start);
            resolve();
          })
        );
      }
      const sorted = [...samples].sort((a, b) => a - b),
        average = samples.reduce((a, b) => a + b, 0) / samples.length;
      return {
        ...this.metrics(),
        frames: samples.length,
        fps: Math.round(1000 / average),
        p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
        cpuMs: Math.round((cpu.reduce((a, b) => a + b, 0) / cpu.length) * 10) / 10,
        ghost: this.ghostLayers,
      };
    } finally {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.enabled = enabled;
      this.controls.update();
      this.draw();
    }
  }
  metrics() {
    return {
      rebuiltModels: this.rebuilt,
      drawCalls: this.renderer.info.render.calls,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }
  dispose() {
    this.suspendDrawing(true);
    this.disposed = true;
    this.sceneOverlay?.dispose();
    this.clear();
    this.leaders.dispose();
    this.groupSelection.dispose();
    this.placementOutline.dispose();
    this.observer.disconnect();
    this.stopNavigationBoost?.();
    this.controls.dispose();
    this.selection.dispose();
    this.glueOverlay.dispose();
    this.networkOverlay.dispose();
    this.kinetic.dispose();
    this.linkOverlay.dispose();
    this.frogTargetOverlay.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
