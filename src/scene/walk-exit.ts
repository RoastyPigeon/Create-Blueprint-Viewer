import { Box3, Frustum, Matrix4, Spherical, Vector3, type PerspectiveCamera } from 'three';
import { isAir, visible, type Block, type Blueprint, type Slice } from '../blueprint.ts';
import type { Viewer } from '../renderer.ts';

// Only inspect real, unhidden cells. The floor and overlays must not count as a building.
export function walkPivot(
  camera: PerspectiveCamera,
  bp: Blueprint,
  slice: Slice,
  hidden: ReadonlySet<Block>,
  hit?: Vector3
) {
  if (hit) return { target: hit, turn: false };
  const forward = camera.getWorldDirection(new Vector3());
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const bounds = new Box3(),
    cell = new Box3(),
    center = new Vector3();
  const shown = (b: Block) => !hidden.has(b) && visible(b.pos, slice) && !isAir(bp.palette[b.state]);
  for (const b of bp.blocks) {
    if (!shown(b)) continue;
    cell.min.fromArray(b.pos);
    cell.max.copy(cell.min).addScalar(1);
    if (frustum.intersectsBox(cell)) {
      return { target: forward.multiplyScalar(3).add(camera.position), turn: false };
    }
    bounds.union(cell);
  }
  if (bounds.isEmpty()) return { target: forward.multiplyScalar(3).add(camera.position), turn: false };
  // A disjoint blueprint can have an empty centre. Aim at a real block near it.
  bounds.getCenter(center);
  const target = new Vector3();
  let best = Infinity;
  for (const b of bp.blocks) {
    if (!shown(b)) continue;
    const p = cell.min.fromArray(b.pos).addScalar(0.5);
    const d = p.distanceToSquared(center);
    if (d < best) {
      target.copy(p);
      best = d;
    }
  }
  return { target, turn: true };
}

export function walkExit(viewer: Viewer, signal: AbortSignal) {
  let frame = 0;
  const cancel = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  for (const event of ['pointerdown', 'wheel', 'keydown'])
    window.addEventListener(event, cancel, { capture: true, signal });
  signal.addEventListener('abort', cancel, { once: true });
  return () => {
    cancel();
    const { camera, controls, blueprint: bp, slice } = viewer;
    if (!bp || signal.aborted) return;
    camera.updateMatrixWorld();
    const r = viewer.renderer.domElement.getBoundingClientRect();
    const hit =
      r.width && r.height ? viewer.walkHitAt(r.left + r.width / 2, r.top + r.height / 2)?.point : undefined;
    const { target, turn } = walkPivot(camera, bp, slice, viewer.visibility.hidden, hit);
    if (!turn || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      controls.target.copy(target);
      controls.update();
      return;
    }
    const eye = camera.position.clone();
    const start = new Spherical().setFromVector3(camera.getWorldDirection(new Vector3()));
    const end = new Spherical().setFromVector3(target.clone().sub(eye));
    const angle = end.theta - start.theta;
    const yaw = Math.atan2(Math.sin(angle), Math.cos(angle));
    const since = performance.now();
    function animate(now: number) {
      if (
        bp !== viewer.blueprint ||
        slice !== viewer.slice ||
        !controls.enabled ||
        eye.distanceToSquared(camera.position) > 1e-8
      )
        return;
      const t = Math.min(1, Math.max(0, (now - since) / 420));
      const k = t * t * (3 - 2 * t);
      controls.target
        .setFromSphericalCoords(end.radius, start.phi + (end.phi - start.phi) * k, start.theta + yaw * k)
        .add(eye);
      controls.update();
      if (t < 1) frame = requestAnimationFrame(animate);
    }
    animate(since);
  };
}
