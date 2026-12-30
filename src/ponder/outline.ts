import { Vector3, type PerspectiveCamera } from 'three';
import type { Viewer } from '../renderer.ts';
import type { MarkPoint } from '../debug/landmarks.ts';
import type { Vec } from '../edit/region.ts';
import type { Rect } from './spotlight.ts';

type XY = [number, number];
export type Outline = XY[];

export function outlinePath(shape: Outline) {
  return 'M' + shape.map((p) => p.join(' ')).join(' L') + ' Z';
}
const cross = ([x, y]: XY, [u, v]: XY) => x * v - y * u;
const delta = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];

// The silhouette anchors callout leaders even when the box has internal seams.
export function hull(points: XY[]): Outline {
  const sorted = points.sort(([a, b], [c, d]) => a - c || b - d);
  function chain(list: XY[]) {
    const out: XY[] = [];
    for (const p of list) {
      while (out.length >= 2) {
        const b = out[out.length - 1];
        if (cross(delta(b, out[out.length - 2]), delta(p, b)) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  }
  return [...chain(sorted), ...chain(sorted.reverse())];
}
export function edges(shape: Outline) {
  const xs = shape.map((p) => p[0]),
    ys = shape.map((p) => p[1]);
  const left = Math.min(...xs),
    top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}
export function center(box: Rect): XY {
  return [box.left + box.width / 2, box.top + box.height / 2];
}
export function rectangle({ left: x, top: y, width: w, height: h }: Rect, pad = 2): Outline {
  return [
    [x - pad, y - pad],
    [x + w + pad, y - pad],
    [x + w + pad, y + h + pad],
    [x - pad, y + h + pad],
  ];
}
export function project(v: Vector3, camera: PerspectiveCamera, r: Rect): XY | undefined {
  v.project(camera);
  if (!(Math.abs(v.z) <= 1)) return;
  return [r.left + ((1 + v.x) * r.width) / 2, r.top + ((1 - v.y) * r.height) / 2];
}
export function spriteBox(
  sprite: NonNullable<MarkPoint['sprite']>,
  v: Vector3,
  camera: PerspectiveCamera,
  r: Rect
) {
  if (!sprite.scale || !sprite.center) return;
  const distance =
    sprite.material?.sizeAttenuation === false ? 1 : -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
  const xy = project(v.clone(), camera, r);
  if (!xy || distance <= 0) return;
  const w = (sprite.scale.x * camera.projectionMatrix.elements[0] * r.width) / (2 * distance);
  const h = (sprite.scale.y * camera.projectionMatrix.elements[5] * r.height) / (2 * distance);
  return rectangle({
    left: xy[0] - sprite.center.x * w,
    top: xy[1] - (1 - sprite.center.y) * h,
    width: w,
    height: h,
  });
}
export function cubeShape(
  at: Vec,
  side: number,
  camera: PerspectiveCamera,
  r: Rect,
  topOnly = false,
  padding = 0
) {
  const points: XY[] = [];
  for (let i = 0; i < 8; i++) {
    if (topOnly && !(i & 2)) continue;
    const p = project(
      new Vector3(...at).add(
        new Vector3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).multiplyScalar(side / 2)
      ),
      camera,
      r
    );
    if (!p) return;
    points.push(p);
  }
  // Needed for the label leader and collision-free caption placement only.
  const shape = hull(points);
  if (!padding) return shape;
  const [cx, cy] = center(edges(shape));
  return shape.map(([x, y]): XY => {
    const scale = 1 + padding / Math.max(1, Math.hypot(x - cx, y - cy));
    return [cx + (x - cx) * scale, cy + (y - cy) * scale];
  });
}
// Name a block by its grid cell. Only the cursor needs to hit the actual model.
export function blockShape(viewer: Viewer, at: Vec, r: Rect, topOnly = false) {
  const block = viewer.blockAt(at);
  if (!block || viewer.visibility.hidden.has(block)) return;
  return cubeShape(new Vector3(...at).addScalar(0.5).toArray(), 1, viewer.camera, r, topOnly);
}

// An elbow must reach the actual boundary even on a tall signal bar or skewed face.
export function boundary(shape: Outline, from: XY, to: XY): XY {
  const ray = delta(to, from);
  let first = 1;
  shape.forEach((a, i) => {
    const side = delta(shape[(i + 1) % shape.length], a);
    const d = cross(ray, side);
    if (!d) return;
    const t = cross(delta(a, from), side) / d;
    const u = cross(delta(a, from), ray) / d;
    if (t >= 0 && u >= 0 && u <= 1) first = Math.min(first, t);
  });
  return [from[0] + ray[0] * first, from[1] + ray[1] * first];
}

// Prefer the centre; a funnel, handle or shaft can have air in the middle.
export function aimPoint(shape: Outline, hits: (x: number, y: number) => boolean) {
  const [x, y] = center(edges(shape));
  if (hits(x, y)) return [x, y] as XY;
  const samples = shape.flatMap((p, i) => {
    const q = shape[(i + 1) % shape.length];
    return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]];
  });
  for (const fraction of [0.4, 0.72, 0.9]) {
    for (const [u, v] of samples) {
      const p: XY = [x + (u - x) * fraction, y + (v - y) * fraction];
      if (hits(...p)) return p;
    }
  }
}
