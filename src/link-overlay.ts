import { postalEndpoints, type PostalEndpoint } from './postal-links.ts';
import { postalLookup, type PostalReport } from './postal-report.ts';
import { transportRoutes } from './transport-routes.ts';
import { transportSegment } from './transport-geometry.ts';
import { Neighborhood } from './neighborhood.ts';
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Vector3,
  MeshBasicMaterial,
  type Camera,
  type WebGLRenderer,
} from 'three';
import { visible, type Block, type Blueprint, type Slice } from './blueprint.ts';
import { OutlineLayer, writeStrokes, type OutlineBox, type Segment, type Stroke } from './outline-layer.ts';
import { arrowHead, cross, dashed, line } from './overlay-marks.ts';
import {
  readSavedLinks,
  linkTouches,
  linksForSelection,
  linkBlocks,
  drawableLink,
  type LinkMode,
  type SavedLink,
} from './saved-links.ts';
import { panelCenter, panelBounds } from './factory-panels.ts';
export const LINK_COLORS = { machine: 0x85cfff, display: 0xe9ba69, factory: 0xc99bff, postal: 0x64d4e8 };
export class LinkOverlay extends Group {
  private saved: SavedLink[] = [];
  private query?: ReturnType<typeof postalLookup>;
  postalFor(block: Block, slot?: string) {
    return this.query?.(block, slot);
  }
  report?: PostalReport;
  endpoints: PostalEndpoint[] = [];
  get links() {
    return [...this.saved, ...(this.report?.links ?? [])];
  }
  warnings: string[] = [];
  mode: LinkMode = 'none';
  private geometry = new BoxGeometry(1, 1, 1);
  private material = new MeshBasicMaterial({ depthTest: false, depthWrite: false });
  private mesh?: InstancedMesh;
  private blueprint?: Blueprint;
  readonly outline = new OutlineLayer();
  /** Link lines plus frame edges currently drawn. */
  get drawnCount() {
    return (this.mesh?.count ?? 0) + this.outline.strokeCount;
  }
  get lineCount() {
    return this.mesh?.count ?? 0;
  }
  renderOutlines(renderer: WebGLRenderer, camera: Camera) {
    if (this.visible) this.outline.render(renderer, camera);
  }
  constructor() {
    super();
    this.visible = false;
  }
  load(
    bp: Blueprint,
    world = new Neighborhood(bp),
    transport?: () => ReturnType<typeof transportRoutes>,
    isPackage?: (id: string) => boolean,
    levels?: () => ReadonlyMap<Block, number>
  ) {
    this.reset();
    this.blueprint = bp;
    const data = readSavedLinks(bp, world);
    this.saved = data.links;
    this.endpoints = postalEndpoints(bp, world);
    this.warnings = data.warnings;
    let standalone: ReturnType<typeof transportRoutes> | undefined;
    this.query = postalLookup(
      world,
      this.endpoints,
      transport ?? (() => (standalone ??= transportRoutes(bp))),
      isPackage,
      levels
    );
  }
  private capacity(count: number) {
    if (this.mesh && this.mesh.instanceMatrix.count >= count) return;
    this.mesh?.removeFromParent();
    this.mesh?.dispose();
    this.mesh = new InstancedMesh(this.geometry, this.material, Math.max(64, count));
    this.mesh.count = 0;
    this.mesh.renderOrder = 995;
    this.add(this.mesh);
  }
  update(
    selected: Block | undefined,
    slice: Slice,
    hidden: Set<Block>,
    slot?: string,
    previewSelection = false
  ) {
    this.report = this.query?.(selected, slot, this.mode.startsWith('postal'));
    const links =
      previewSelection && selected && this.mode === 'none'
        ? this.saved.filter((l) => l.owners.includes(selected) && linkTouches(l, selected, slot))
        : linksForSelection(this.links, selected, this.mode, slot);
    this.visible = !!links.length;
    if (!links.length) {
      if (this.mesh) this.mesh.count = 0;
      this.outline.clear();
      return;
    }
    const strokes: Stroke[] = [],
      add = (segments: Segment[], width: number, color: number) => {
        if (segments.length) strokes.push({ segments, width, color: new Color(color) });
      };
    const frames = new Map<number, { blocks: Block[]; boxes: OutlineBox[] }>(),
      bodies = new Map<string, OutlineBox>();
    const drawn = new Set<string>();
    const shown = (b?: Block) => !b || (!hidden.has(b) && visible(b.pos, slice));
    for (const l of links) {
      const path = this.report?.paths.get(l);
      const color =
        l.kind === 'possible'
          ? 0xf7c575
          : l.kind === 'take'
            ? 0x72d5ff
            : l.kind === 'deposit'
              ? 0xf5b867
              : LINK_COLORS[l.category];
      const highlighted = path
        ? new Set([l.from.block!, l.to.block!, ...path.flatMap((s) => [...(s.store ?? [])])])
        : linkBlocks([l]);
      for (const b of highlighted) {
        if (hidden.has(b) || !visible(b.pos, slice)) continue;
        const frameColor = l.category === 'machine' && l.owners.includes(b) ? LINK_COLORS.machine : color;
        let frame = frames.get(frameColor);
        if (!frame) frames.set(frameColor, (frame = { blocks: [], boxes: [] }));
        const bounds =
          slot && b === selected ? panelBounds(this.blueprint!.palette[b.state], b, slot) : undefined;
        const box: OutlineBox = bounds
          ? { min: bounds.min.toArray(), max: bounds.max.toArray() }
          : { min: b.pos, max: b.pos.map((v) => v + 1) };
        if (bounds) {
          if (!frame.boxes.some((x) => x.min.join() === box.min.join())) frame.boxes.push(box);
        } else if (!frame.blocks.includes(b)) frame.blocks.push(b);
        bodies.set(box.min.join() + '|' + box.max.join(), box);
      }
      if (path) {
        for (const { from, to, via, edge } of path) {
          if (!edge || ![from, to, via, edge.from, edge.to, edge.fromAnchor, edge.toAnchor].every(shown))
            continue;
          const [first, last] = transportSegment(edge);
          const forward = edge.from === from || edge.fromAnchor === from;
          const [a, b] = forward ? [first, last] : [last, first];
          const key = a.toArray().join() + '>' + b.toArray().join();
          if (drawn.has(key)) continue;
          drawn.add(key);
          const length = a.distanceTo(b);
          if (length < 0.01) continue;
          add(l.kind === 'possible' ? dashed(a, b, 3, 3) : line(a, b), 0.035, color);
          const head = Math.min(0.23, length * 0.28);
          add(arrowHead(a, b, { at: 0.68, length: head, halfWidth: head * 0.57, planes: 2 }), 0.036, color);
        }
        continue;
      }
      if (!drawableLink(l, slice, hidden)) continue;
      const anchor = (end: SavedLink['from']) => {
        const state = end.block && this.blueprint!.palette[end.block.state];
        return new Vector3(...end.pos!).add(
          end.slot && state?.name === 'create:factory_gauge'
            ? panelCenter(state, end.slot)
            : new Vector3(0.5, 0.5, 0.5)
        );
      };
      const a = anchor(l.from),
        b = anchor(l.to);
      if (l.to.status === 'air') add(cross(b), 0.04, color);
      if (l.category === 'postal') add(dashed(a, b), 0.025, color);
      else add(line(a, b), 0.035, color);
      // A second pair of barbs keeps the gauge arrow readable edge-on to the first pair.
      const length = a.distanceTo(b);
      if (l.directed && length > 0.1) {
        const head = Math.min(0.24, length * 0.3);
        add(
          arrowHead(a, b, {
            at: 0.65,
            length: head,
            halfWidth: head * 0.55,
            planes: l.category === 'factory' ? 2 : 1,
          }),
          0.035,
          color
        );
      }
    }
    this.outline.set(
      [...frames].map(([color, f]) => ({
        segments: OutlineLayer.contour(f.blocks, f.boxes),
        width: 0.04,
        color: new Color(color),
      })),
      [...bodies.values()]
    );
    this.capacity(strokes.reduce((n, s) => n + s.segments.length, 0));
    writeStrokes(this.mesh!, strokes);
  }
  reset() {
    this.outline.clear();
    this.mesh?.dispose();
    this.clear();
    this.mesh = undefined;
    this.blueprint = undefined;
    this.saved = [];
    this.report = undefined;
    this.query = undefined;
    this.endpoints = [];
    this.warnings = [];
    this.mode = 'none';
    this.visible = false;
  }
  dispose() {
    this.reset();
    this.geometry.dispose();
    this.material.dispose();
    this.outline.dispose();
  }
}
