import { enterMark, fadeOut } from './motion.ts';
import { handleMaterial } from './search.ts';
import {
  boundary,
  cubeShape,
  center,
  edges,
  blockShape,
  outlinePath,
  rectangle,
  spriteBox,
  type Outline,
} from './outline.ts';
import type { Follow } from './follow.ts';
import type { Viewer } from '../renderer.ts';
import { Landmarks, type Landmark, type MarkPoint } from '../debug/landmarks.ts';
import { Vector3 } from 'three';
import type { Vec } from '../edit/region.ts';

// Coordinates are block positions. Offset the anchor for thin surfaces or ports.
export type Callout =
  | [label: string, block: Vec, offset?: Vec]
  | [
      label: string,
      symbol: Landmark | 'firstActor' | 'rate' | 'materials' | 'need' | (() => Vec | undefined),
      owner?: Vec,
    ];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function callouts(root: HTMLElement, viewer: Viewer, bar: HTMLElement, follow: Follow) {
  const canvas = viewer.renderer.domElement;
  function svg<K extends keyof SVGElementTagNameMap>(tag: K, parent: Element) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    parent.append(node);
    return node;
  }
  const layer = svg('svg', root);
  if (bar.parentNode === root) root.insertBefore(layer, bar);
  layer.classList.add('ponder-callouts');
  layer.setAttribute('aria-hidden', 'true');
  // Keep a label's SVG alive as the camera moves. Only a new label draws in.
  function create(label: string) {
    const group = svg('g', layer),
      path = svg('path', group),
      g = svg('g', group),
      bg = svg('rect', g),
      t = svg('text', g);
    enterMark(group);
    t.textContent = label;
    path.setAttribute('pathLength', '1');
    return { group, g, path, bg, t };
  }
  const live = new Map<string, ReturnType<typeof create>>();
  function prune(keep: Set<string>) {
    for (const [id, item] of live)
      if (!keep.has(id)) {
        live.delete(id);
        item.group.setAttribute('aria-hidden', 'true');
        item.g.removeAttribute('role');
        item.g.removeAttribute('tabindex');
        item.g.onclick = item.g.onkeydown = null;
        fadeOut(item.group);
      }
  }
  let last = '';
  return (labels: readonly Callout[] = [], pick?: (cell: Vec) => void) => {
    if (!labels.length) {
      follow.mark('labels', []);
      if (last) prune(new Set());
      last = '';
      return 0;
    }
    const rect = canvas.getBoundingClientRect(),
      panel = bar.getBoundingClientRect();
    const points = locate(labels, viewer, rect, panel);
    follow.mark(
      'labels',
      points.flatMap((p) => (p.cell ? [p.cell] : []))
    );
    // A challenge checklist occupies one corner, not the full width above the scene.
    const docked = bar.classList.contains('docked');
    const above = panel.top < rect.top;
    const top = Math.max(rect.top + 22, !docked && above ? panel.bottom + 20 : 0);
    const bottom = Math.min(rect.bottom - 22, docked || above ? rect.bottom : panel.top - 20);
    const key = JSON.stringify([
      points,
      rect.left,
      rect.width,
      top,
      bottom,
      !!pick,
      docked && panel.toJSON(),
    ]);
    if (key === last) return points.length;
    last = key;
    layer.setAttribute('aria-hidden', String(!pick));
    const keep = new Set<string>();
    const used: { left: number; right: number; cy: number }[] = [];
    const obstacles = Array.from(
      document.querySelectorAll<HTMLElement>(
        '#selection-card:not([hidden]),.rate-hit:not([hidden]),.view-toolbar'
      ),
      (e) => e.getBoundingClientRect()
    );
    if (docked) obstacles.push(panel);
    // Keep captions clear of other badges, even when the target is a neighbouring block.
    for (const key of ['actor', 'gauge'] as const)
      for (const m of viewer.kinetic.landmarks?.groups.get(key) ?? []) {
        if (!m.sprite || m.visible === false) continue;
        const shape = spriteBox(m.sprite, new Vector3(...m.at), viewer.camera, rect);
        if (!shape) continue;
        const b = edges(shape);
        obstacles.push(new DOMRect(b.left, b.top, b.width, b.height));
      }
    points.forEach(({ label, x, y, radius, shape, cell }, i) => {
      const key = cell && pick ? 'pick:' + cell.join(',') + label : label;
      const id = keep.has(key) ? key + '#' + i : key;
      keep.add(id);
      const item = live.get(id) ?? create(label);
      live.set(id, item);
      const { g, path, bg, t } = item;
      if (cell && pick) {
        g.setAttribute('role', 'button');
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-label', '选中' + label + '，坐标 ' + cell.join(' / '));
        g.onclick = () => pick(cell);
        g.onkeydown = (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          pick(cell);
        };
      }
      const width = Math.ceil(t.getComputedTextLength()) + 20;
      const vertical = points.length === 2 && points[1].x - points[0].x < 40;
      const sign = !vertical && points.length > 1 ? (i ? 1 : -1) : x > rect.left + rect.width / 2 ? -1 : 1;
      const gap = Math.max((shape ? edges(shape).width / 2 : radius) + 38, 64);
      const sides = [sign, -sign].map((s) =>
        clamp(x + s * gap - (s < 0 ? width : 0), rect.left + 8, rect.right - width - 8)
      );
      const dy = vertical && y > points[1 - i].y ? 1 : -1;
      const candidates = [72, -72, 116, -116, 36, -36]
        .map((d) => d * dy)
        .map((d) => clamp(y + d, top, bottom));
      const places = candidates.flatMap((cy) => sides.map((left) => ({ left, right: left + width, cy })));
      const clear = ({ left, right, cy }: (typeof places)[number]) =>
        !used.some((b) => b.right + 6 > left && b.left - 6 < right && Math.abs(b.cy - cy) < 34) &&
        !points.some((p) => {
          const w = p.shape ? edges(p.shape).width / 2 : p.radius,
            h = p.shape ? edges(p.shape).height / 2 : p.radius;
          return p.x > left - w - 6 && p.x < right + w + 6 && Math.abs(cy - p.y) < h + 18;
        });
      const place =
        places.find(
          (p) =>
            clear(p) &&
            !obstacles.some(
              (b) => b.left < p.right + 5 && b.right > p.left - 5 && b.top < p.cy + 18 && b.bottom > p.cy - 18
            )
        ) ??
        places.find(clear) ??
        places[0];
      const { left, right, cy } = place;
      used.push(place);
      const start = clamp(x, left, right);
      const elbow = start + Math.sign(x - start) * Math.min(20, Math.abs(x - start));
      const len = Math.hypot(x - elbow, y - cy) || 1;
      const arc = 'a' + radius + ' ' + radius + ' 0 1 0 ';
      const end = shape
        ? boundary(shape, [elbow, cy], [x, y])
        : [x + ((elbow - x) * radius) / len, y + ((cy - y) * radius) / len];
      const contour = cell
        ? ''
        : shape
          ? outlinePath(shape)
          : `M${x - radius} ${y} ${arc}${2 * radius} 0 ${arc}${-2 * radius} 0`;
      path.setAttribute('d', `M${start} ${cy} H${elbow} L${end.join(' ')} ${contour}`);
      bg.setAttribute('x', String(left));
      bg.setAttribute('y', String(cy - 14));
      bg.setAttribute('height', '28');
      bg.setAttribute('width', String(width));
      bg.setAttribute('rx', '4');
      t.setAttribute('x', String(left + 10));
      t.setAttribute('y', String(cy + 5));
    });
    prune(keep);
    return points.length;
  };
}

// Capture only during a lesson. Ordinary viewing never collects a second
// list of network geometry. An already active player's overlay needs one refresh.
export function trackMarks(viewer: Viewer) {
  const marks = new Landmarks();
  viewer.kinetic.landmarks = marks;
  if (viewer.kineticEnabled) viewer.setKineticEnabled(true);
  return () => {
    if (viewer.kinetic.landmarks === marks) viewer.kinetic.landmarks = undefined;
  };
}

export function locate(labels: readonly Callout[], viewer: Viewer, rect: DOMRect, panel?: DOMRect) {
  const points: { label: string; x: number; y: number; radius: number; cell?: Vec; shape?: Outline }[] = [];
  const v = new Vector3(),
    camera = viewer.camera;
  const marked = new Set<string>();
  for (const [label, target, offset] of labels) {
    // A plate and the lamp beneath it can be closer than one icon at this zoom.
    const id = typeof target === 'function' ? label : JSON.stringify([target, offset]);
    if (marked.has(id)) continue;
    marked.add(id);
    let best = Infinity,
      point: (typeof points)[number] | undefined;
    function offer(x: number, y: number, score: number, value?: string, radius = 15, shape?: Outline) {
      if (shape) [x, y] = center(edges(shape));
      if (score >= best || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
      if (panel && x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom) return;
      best = score;
      point = {
        radius,
        shape,
        label: label.replace('{n}', value ?? '?'),
        x: Math.round(x),
        y: Math.round(y),
      };
    }
    function project(value?: string, shape?: Outline) {
      v.project(camera);
      if (!Number.isFinite(v.z) || Math.abs(v.z) > 1) return;
      const priority = target === 'actor' && value === '1' ? -3 : 0;
      offer(
        rect.left + (rect.width * (1 + v.x)) / 2,
        rect.top + (rect.height * (1 - v.y)) / 2,
        v.x * v.x + v.y * v.y + priority,
        value,
        15,
        shape
      );
    }
    if (typeof target === 'function') {
      const p = target();
      if (p) {
        v.set(...p);
        project();
      }
    } else if (typeof target !== 'string') {
      v.set(...target).addScalar(0.5);
      if (offset) v.add(new Vector3(...offset));
      const topOnly = offset?.[1] === 0.5;
      project(undefined, blockShape(viewer, target, rect, topOnly));
      if (point?.shape && !topOnly) point.cell = target;
    } else if (target === 'need' || target === 'materials') {
      const row = document.querySelector(target === 'need' ? '.rt-rate-row .rt-rate-have' : handleMaterial);
      const r = row?.getBoundingClientRect();
      if (r?.width) offer(...center(r), 0, undefined, 6, rectangle(r));
    } else if (target === 'rate') {
      for (const button of document.querySelectorAll<HTMLElement>('.rate-hit:not([hidden])')) {
        const r = button.getBoundingClientRect();
        if (!r.width) continue;
        offer(
          ...center(r),
          button.getAttribute('aria-pressed') === 'true' ? 0 : 1,
          undefined,
          21,
          rectangle(r)
        );
      }
    } else if (viewer.kineticEnabled && viewer.kinetic.visible) {
      // Only project the winning landmark, even for a large network.
      let chosen: MarkPoint | undefined;
      for (const m of viewer.kinetic.landmarks?.groups.get(target === 'firstActor' ? 'actor' : target) ??
        []) {
        if (target === 'firstActor' && m.value !== '1') continue;
        if (m.visible === false || (offset && !offset.every((n, i) => n === m.owner?.pos[i]))) continue;
        v.set(...m.at);
        const previous = best;
        project(m.value, m.sprite ? spriteBox(m.sprite, v, camera, rect) : undefined);
        if (best < previous) chosen = m;
      }
      if (point && chosen) {
        if (chosen.side) point.shape = cubeShape(chosen.at, chosen.side, camera, rect, false, 2);
        if ((target === 'assembler' || target === 'pump') && chosen.owner) {
          point.shape = blockShape(viewer, chosen.owner.pos, rect);
          if (point.shape) point.cell = chosen.owner.pos;
        }
        if (point.shape) [point.x, point.y] = center(edges(point.shape));
      }
    }
    if (point) points.push(point);
  }
  return points.sort((a, b) => a.x - b.x);
}
