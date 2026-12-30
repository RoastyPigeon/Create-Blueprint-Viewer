import { Vector3, type Camera } from 'three';
import { aimPoint, center, edges, blockShape, outlinePath, type Outline } from './outline.ts';
import type { Follow } from './follow.ts';
import type { Viewer } from '../renderer.ts';
import type { Vec } from '../edit/region.ts';

// Use the same support and face as placeAt, even while orbiting the scene.
// The flat belt's top is at 13/16 in both versions (block/belt/middle.json).
export function targetFace(pos: Vec, side: number, block?: string) {
  const axis = Math.floor(side / 2);
  const center = new Vector3(...pos).addScalar(0.5);
  const top = side === 3 && block === 'create:belt';
  center.setComponent(axis, pos[axis] + (top ? 13 / 16 : side % 2));
  const radius = side === 3 ? 0.42 : 0.19;
  const edges = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map((pair) => {
    const v = center.clone();
    pair.forEach((sign, i) => {
      const d = (axis + i + 1) % 3;
      v.setComponent(d, v.getComponent(d) + radius * sign);
    });
    return v;
  });
  return { center, edges };
}

export function lessonTarget(overlay: HTMLElement, camera: Camera, canvas: HTMLElement, follow: Follow) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('ponder-face');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  svg.append(path);
  overlay.prepend(svg);
  function show(shape: Outline) {
    path.classList.add('lit');
    path.setAttribute('d', outlinePath(shape));
    follow.mark('aim', []);
  }
  return {
    block(viewer: Viewer, at: Vec) {
      const shape = blockShape(viewer, at, canvas.getBoundingClientRect());
      if (!shape) {
        this.hide();
        return;
      }
      path.classList.remove('lit');
      follow.mark('aim', [at]);
      const [x, y] =
        aimPoint(shape, (x, y) => viewer.walkBlockAt(x, y) === viewer.blockAt(at)) ?? center(edges(shape));
      return { left: x - 19, top: y - 19, width: 38, height: 38 };
    },
    hide() {
      follow.mark('aim', []);
      path.classList.remove('lit');
    },
    project(pos: Vec, side: number, block?: string) {
      const { center, edges } = targetFace(pos, side, block);
      const box = canvas.getBoundingClientRect();
      const project = (v: Vector3) => {
        v.project(camera);
        return [box.left + ((1 + v.x) * box.width) / 2, box.top + ((1 - v.y) * box.height) / 2];
      };
      show(edges.map((v) => project(v) as [number, number]));
      const [x, y] = project(center);
      return { left: x - 19, top: y - 19, width: 38, height: 38, key: pos.join(',') + '/' + side };
    },
  };
}
