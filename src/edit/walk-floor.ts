import {
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  RepeatWrapping,
  FrontSide,
} from 'three';
import { isAir } from '../blueprint.ts';
import type { Viewer } from '../renderer.ts';
import type { Vec } from './region.ts';
import { screenRay } from './region-overlay.ts';

/** A grid aligned to block corners. Never enters the block index or the exported structure. */
export function walkFloor(viewer: Viewer) {
  const pixels = new Uint8Array(32 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const tone = x % 16 === 0 || y % 16 === 0 ? 40 : x < 16 === y < 16 ? 83 : 72;
      pixels.set([tone - 10, tone, tone + 6, 255], 4 * (x + 32 * y));
    }
  const texture = new DataTexture(pixels, 32, 32);
  texture.magFilter = NearestFilter;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  const grid = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  // Draw before translucent annotations, with the real model's depth buffer.
  grid.renderOrder = -1;
  grid.rotation.x = -Math.PI / 2;
  grid.visible = false;
  // Depth testing hides the cursor wherever a placed block covers the grid.
  const tile = new Mesh(grid.geometry, new MeshBasicMaterial({ color: 0xffce77 }));
  tile.rotation.x = grid.rotation.x;
  tile.scale.set(0.94, 0.94, 1);
  tile.visible = false;
  viewer.scene.add(grid, tile);
  viewer.controls.addEventListener('change', clear);
  function clear() {
    if (tile.visible) {
      tile.visible = false;
      viewer.requestDraw();
    }
  }
  function highlight(pos?: Vec) {
    if (!pos) return clear();
    const x = pos[0] + 0.5,
      z = pos[2] + 0.5;
    if (tile.visible && tile.position.x === x && tile.position.z === z) return;
    tile.position.set(x, y - 0.001, z);
    tile.visible = true;
    viewer.requestDraw();
  }
  const cursor = document.createElement('div');
  cursor.className = 'walk-aim';
  cursor.hidden = true;
  cursor.textContent = '+';
  const hud = document.createElement('div');
  hud.className = 'walk-hud';
  hud.hidden = true;
  viewer.renderer.domElement.parentElement!.append(cursor, hud);
  let w = 0,
    d = 0,
    y = 0;
  function covers(x: number, z: number) {
    return x >= -8 && z >= -8 && x < w + 8 && z < d + 8;
  }
  let mode: 'view' | 'edit' | 'walk' = 'view';
  let enabled = true,
    drop = 0,
    active = false;
  let cached: typeof viewer.blueprint,
    bottom = 0;
  grid.onBeforeRender = (_renderer, _scene, camera) => {
    // Fade the reference as the camera crosses the plane. The underside is culled.
    const fade = Math.max(0, Math.min(1, (camera.position.y - y) * 2));
    grid.material.opacity = (mode === 'view' ? 0.21 : 1) * fade;
  };
  function update(next: typeof mode = 'walk', previousHeight?: number) {
    clear();
    mode = next;
    const bp = viewer.blueprint;
    if (!bp) return hide();
    if (bp !== cached) {
      cached = bp;
      w = bp.size[0];
      d = bp.size[2];
      bottom = bp.fromScratch
        ? 0
        : bp.blocks.reduce(
            (low, b) => (isAir(bp.palette[b.state]) ? low : Math.min(low, b.pos[1])),
            Infinity
          );
      if (!Number.isFinite(bottom)) bottom = 0;
    }
    active = mode === 'walk' || (mode === 'edit' && (!!bp.fromScratch || !bp.blocks.length));
    if (previousHeight !== undefined && drop) {
      // Placing a block on a lowered grid can move the blueprint's origin.
      // Consume the gap once so the floor doesn't drop again after that edit.
      drop = Math.max(0, bottom - previousHeight);
    }
    y = bottom - drop;
    grid.position.set(w / 2, y - 0.002, d / 2);
    grid.scale.set(w + 16, d + 16, 1);
    texture.repeat.set((w + 16) / 2, (d + 16) / 2);
    grid.visible = enabled;
    viewer.requestDraw();
  }
  function hide() {
    clear();
    cached = undefined;
    active = false;
    if (grid.visible) viewer.requestDraw();
    grid.visible = false;
    cursor.hidden = true;
  }
  function adjust(command: string) {
    if (command === 'floor-toggle') enabled = !enabled;
    else {
      enabled = true;
      if (command === 'floor-reset') drop = 0;
      else drop = Math.max(0, Math.min(64, drop + (command === 'floor-down' ? 1 : -1)));
    }
    update(mode);
    return !enabled ? '参考地板已隐藏' : drop ? '参考地板下移 ' + drop + ' 格' : '参考地板已贴底';
  }
  return {
    cursor,
    hud,
    highlight,
    get height() {
      return y;
    },
    update,
    adjust,
    solid(x: number, j: number, z: number) {
      return active && j === y - 1 && covers(x, z);
    },
    hit(x: number, z: number): Vec | undefined {
      if (!active || !grid.visible) return;
      const ray = screenRay(viewer, x, z);
      if (ray.direction.y >= 0) return;
      const t = (y - ray.origin.y) / ray.direction.y;
      if (t < 0) return;
      const p = ray.origin.clone().addScaledVector(ray.direction, t).floor();
      if (covers(p.x, p.z)) return [p.x, y - 1, p.z];
    },
    hide,
    dispose() {
      viewer.controls.removeEventListener('change', clear);
      tile.removeFromParent();
      tile.material.dispose();
      cursor.remove();
      hud.remove();
      grid.removeFromParent();
      grid.geometry.dispose();
      grid.material.dispose();
      texture.dispose();
    },
  };
}
