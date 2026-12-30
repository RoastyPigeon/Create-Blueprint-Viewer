import { previewBinding } from './binding-data.ts';
import type { BindingPoint } from './binding-targets.ts';
import { previewSamples } from './preview-faces.ts';
import { previewMaterial } from './preview-material.ts';
import { glueEdges } from '../glue-overlay.ts';
import { multiblockRule } from '../multiblock-rules.ts';
import { hasCT, isStainedGlass } from '../connected-textures.ts';
import type { Step } from './history.ts';
import { isPreviewPipe, connectedPreview, pastePreview } from './preview-models.ts';
import { storagePreview } from './storage-preview.ts';
import * as THREE from 'three';
import type { Viewer } from '../renderer.ts';
import type { Resources } from '../resources.ts';
import type { State } from '../blueprint.ts';
import { axes, profileFor, volume, type Region, type Face, type Vec } from './region.ts';

// SchematicAndQuillHandler and SchematicToolBase in Create 6.0.8 and 6.0.10.
const schematicBlue = 0x6886c5;
const maxSamples = 512;
export function screenRay(viewer: Viewer, x: number, y: number) {
  const rect = viewer.renderer.domElement.getBoundingClientRect();
  const caster = new THREE.Raycaster();
  caster.setFromCamera(
    new THREE.Vector2(((x - rect.left) * 2) / rect.width - 1, 1 - ((y - rect.top) * 2) / rect.height),
    viewer.camera
  );
  return caster.ray;
}
export function faceAt(ray: THREE.Ray, box: Region): Face | undefined {
  const min = new THREE.Vector3(...box.min),
    max = min.clone().add(new THREE.Vector3(...box.size));
  const point = ray.intersectBox(new THREE.Box3(min, max), new THREE.Vector3());
  if (!point) return;
  let best = Infinity,
    face: Face | undefined;
  for (const axis of axes)
    for (const side of [-1, 1] as const) {
      const dist = Math.abs(point.getComponent(axis) - (side === 1 ? max : min).getComponent(axis));
      if (dist < best) {
        face = { axis, side };
        best = dist;
      }
    }
  return face;
}
export function anchorAt(
  viewer: Viewer,
  e: Pick<PointerEvent, 'clientX' | 'clientY' | 'altKey'>,
  y: number,
  adjacent: boolean
): Vec | undefined {
  const ray = screenRay(viewer, e.clientX, e.clientY);
  if (e.altKey)
    return ray
      .at(viewer.camera.position.distanceTo(viewer.controls.target), new THREE.Vector3())
      .floor()
      .toArray();
  const block = viewer.walkBlockAt(e.clientX, e.clientY);
  if (block) {
    const pos: Vec = [...block.pos];
    const face = faceAt(ray, { min: pos, size: [1, 1, 1] });
    if (face && adjacent) pos[face.axis] += face.side;
    return pos;
  }
  const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
  return hit?.floor().setY(y).toArray();
}

function instances(geometry: THREE.BufferGeometry, material: THREE.Material, capacity = maxSamples) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1100;
  return mesh;
}
function place(mesh: THREE.InstancedMesh, positions: Vec[], offset = 0) {
  const m = new THREE.Matrix4();
  mesh.count = positions.length;
  positions.forEach(([x, y, z], i) =>
    mesh.setMatrixAt(i, m.makeTranslation(x + offset, y + offset, z + offset))
  );
  mesh.instanceMatrix.needsUpdate = true;
}

/** Frame the eight corners in camera space. Keep the orbit target, angle and
 * the original zoom whenever the preview already fits. Never accumulate dolly. */
export function pasteFraming(viewer: Pick<Viewer, 'camera' | 'requestDraw'>) {
  const { camera } = viewer,
    base = camera.position.clone(),
    far = camera.far;
  const rotation = camera.quaternion.clone(),
    inverse = rotation.clone().invert();
  const point = new THREE.Vector3(),
    back = new THREE.Vector3(0, 0, 1).applyQuaternion(rotation);
  return (area?: Region) => {
    let extra = 0;
    if (area) {
      const half = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
      for (let bits = 0; bits < 8; bits++) {
        point.fromArray(area.min);
        for (const i of axes)
          if (bits & (1 << i)) point.setComponent(i, point.getComponent(i) + area.size[i]);
        point.sub(base).applyQuaternion(inverse);
        const depth = Math.max(
          camera.near * 2,
          Math.abs(point.x) / (half * camera.aspect * 0.87),
          Math.abs(point.y) / (half * (point.y > 0 ? 0.61 : 0.8))
        );
        extra = Math.max(extra, depth + point.z);
      }
    }
    camera.position.copy(base).addScaledVector(back, extra);
    camera.far = Math.max(far, extra * 4);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    viewer.requestDraw();
  };
}

/** Non-pickable, bounded sample of the model with exact extents. */
export function regionOverlay(viewer: Viewer) {
  const group = new THREE.Group();
  group.visible = false;
  viewer.annotations.add(group);
  const cube = new THREE.BoxGeometry();
  const tinted = (color: number, opacity: number) =>
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  const fill = new THREE.Mesh(cube, tinted(schematicBlue, 0.07));
  const edgeMaterial = tinted(0xffffff, 1);
  const wire = instances(new THREE.BoxGeometry(), edgeMaterial, 12);
  const uv = cube.getAttribute('uv'),
    baseUV = uv.clone();
  let textures: Resources | undefined;
  function surface(res: Resources) {
    if (textures === res) return;
    textures = res;
    for (const mesh of [fill, plane]) {
      void viewer.selectionTexture(res, mesh === plane).then((map) => {
        if (textures !== res) return;
        mesh.material.map = map ?? null;
        mesh.material.opacity = map ? (mesh === plane ? 0.52 : 0.36) : mesh === plane ? 0.42 : 0.07;
        mesh.material.needsUpdate = true;
        viewer.requestDraw();
      });
    }
  }
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(), tinted(0xffbf39, 0.42));
  const conflicts = instances(new THREE.BoxGeometry(0.98, 0.98, 0.98), tinted(0xff2828, 0.44));
  const arrow = new THREE.ArrowHelper();
  for (const child of [arrow.line, arrow.cone]) {
    Object.assign(child.material, { transparent: true, depthWrite: false, depthTest: false });
    child.renderOrder = 1105;
  }
  arrow.setColor(0xffc443);
  arrow.setLength(1, 0.35, 0.27);
  fill.renderOrder = 1101;
  conflicts.renderOrder = 1102;
  plane.renderOrder = 1103;
  wire.renderOrder = 1104;
  group.add(fill, wire, plane, arrow, conflicts);
  const normal = new THREE.Vector3(),
    center = new THREE.Vector3(),
    point = new THREE.Vector3();
  const ghost = new THREE.Group();
  // Model parts such as large cog teeth may extend beyond their block.
  const modelBounds = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
  // Preview bodies need the world's depth buffer. Only their outlines belong to the overlay.
  ghost.visible = false;
  viewer.scene.add(ghost);
  let meshes: { mesh: ReturnType<typeof instances>; step?: number[] }[] = [],
    sample = previewSamples([]),
    generation = 0,
    key = '';
  function release() {
    for (const { mesh } of meshes) {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    meshes = [];
    modelBounds.min.setScalar(0);
    modelBounds.max.setScalar(1);
  }
  type Paste = { step: Step; origin: Vec };
  type Source = { paste?: Paste; point?: BindingPoint };
  async function material(state: State | undefined, res: Resources, { size, min }: Region, source?: Source) {
    const paste = source?.paste;
    const nbt = state
      ? previewBinding(res.bindingTargets?.devices[state.name], min, source?.point)
      : undefined;
    const storage = state && multiblockRule(state)?.group === 'controller';
    const connected =
      state &&
      (storage
        ? size[0] * size[1] * size[2] <= maxSamples
        : isPreviewPipe(state) || hasCT(state, res) || isStainedGlass(state));
    const id = state ? JSON.stringify([state, nbt]) + (connected ? size.join(',') : '') : '';
    if (!paste && id === key) {
      if (!connected) for (const { mesh, step } of meshes) place(mesh, sample(step));
      return;
    }
    key = paste ? 'paste' : id;
    release();
    const request = ++generation;
    if (!state && !paste) return;
    try {
      const assembly = paste
        ? pastePreview(paste.step, paste.origin, size, maxSamples)
        : connected && state
          ? storage
            ? storagePreview(state, size, profileFor(state.name, res.catalog?.structures))
            : connectedPreview(res.displayState(state), size, sample())
          : undefined;
      for (const members of assembly?.groups ?? [undefined]) {
        if (request !== generation) return;
        const block = members?.[0],
          world = assembly?.world;
        const parts = await viewer.previewParts(
          block && world ? world.at(block.pos) : state!,
          res,
          block && world ? { block, world } : { nbt }
        );
        if (request !== generation) {
          for (const part of parts) part.geometry.dispose();
          return;
        }
        const positions = members?.map((b) => b.pos);
        for (const part of parts) {
          if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
          modelBounds.union(part.geometry.boundingBox!);
          const mat = previewMaterial(part.material, part.geometry);
          const mesh = instances(part.geometry, mat, members?.length);
          place(mesh, positions ?? sample(part.hideAgainst));
          meshes.push({ mesh, step: part.hideAgainst });
          ghost.add(mesh);
        }
      }
      viewer.requestDraw();
    } catch {
      if (request === generation) {
        key = '';
        release();
        viewer.requestDraw();
      }
    }
  }
  function highlight(face?: Face, locked = false) {
    plane.material.color.set(locked ? 0x65ffb0 : 0xffbf39);
    arrow.setColor(locked ? 0x65ffb0 : 0xffc443);
    plane.visible = arrow.visible = !!face;
    if (face) {
      const { axis, side } = face;
      normal.set(0, 0, 0).setComponent(axis, side);
      plane.position.copy(center).addScaledVector(normal, fill.scale.getComponent(axis) / 2);
      plane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      plane.scale.set(axis === 0 ? fill.scale.z : fill.scale.x, axis === 1 ? fill.scale.z : fill.scale.y, 1);
      const p = plane.geometry.getAttribute('uv');
      for (let i = 0; i < 4; i++) p.setXY(i, (i % 2) * plane.scale.x, i < 2 ? plane.scale.y : 0);
      p.needsUpdate = true;
      arrow.position.copy(plane.position);
      arrow.setDirection(normal);
    }
    viewer.requestDraw();
  }
  function update(
    box: Region,
    occupied: Vec[],
    state: State | undefined,
    res: Resources,
    face?: Face,
    locked = false,
    style: 'region' | 'invalid' | 'hand' = 'region',
    source?: Source
  ) {
    group.visible = ghost.visible = true;
    fill.visible = style !== 'hand';
    edgeMaterial.opacity = style === 'hand' ? 0.68 : 1;
    fill.scale.set(...box.size);
    surface(res);
    // BoxGeometry emits four UVs per side in X, Y, Z pairs.
    for (let i = 0; i < uv.count; i++) {
      const a = Math.floor(i / 8);
      uv.setXY(i, baseUV.getX(i) * box.size[a === 0 ? 2 : 0], baseUV.getY(i) * box.size[a === 1 ? 2 : 1]);
    }
    uv.needsUpdate = true;
    const max = box.min.map((v, i) => v + box.size[i]) as Vec;
    const m = new THREE.Matrix4();
    wire.count = 0;
    for (const e of glueEdges({ min: box.min, max, entityIndex: -1 }, style === 'hand' ? 1 / 80 : 1 / 24)) {
      m.makeScale(e.size[0], e.size[1], e.size[2]).setPosition(e.center[0], e.center[1], e.center[2]);
      wire.setMatrixAt(wire.count++, m);
    }
    wire.instanceMatrix.needsUpdate = true;
    center.set(...box.min).addScaledVector(fill.scale, 0.5);
    fill.position.copy(center);
    edgeMaterial.color.set(style === 'invalid' || (state && occupied.length) ? 0xff7461 : schematicBlue);
    place(conflicts, state ? occupied : [], 0.5);
    ghost.position.set(...box.min);
    const positions: Vec[] = [];
    const [w, h] = box.size,
      total = volume(box);
    if (state)
      for (let i = 0; i < Math.min(total, maxSamples); i++) {
        const n = Math.floor((i * total) / Math.min(total, maxSamples));
        positions.push([n % w, Math.floor(n / w) % h, Math.floor(n / (w * h))]);
      }
    sample = previewSamples(positions);
    void material(state, res, box, source);
    highlight(face, locked);
  }
  function project(label: HTMLElement) {
    const canvas = viewer.renderer.domElement;
    point.copy(center).project(viewer.camera);
    label.hidden = !group.visible || Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
    if (label.hidden) return;
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    const x = ((point.x + 1) * width) / 2;
    // A fixed offset from the centre covers the selected component when zoomed in.
    let top = height,
      bottom = 0;
    for (let bits = 0; bits < 8; bits++) {
      for (const i of axes) {
        const edge =
          bits & (1 << i)
            ? fill.scale.getComponent(i) - 1 + modelBounds.max.getComponent(i)
            : modelBounds.min.getComponent(i);
        point.setComponent(i, ghost.position.getComponent(i) + edge);
      }
      point.project(viewer.camera);
      if (Math.abs(point.z) > 1) continue;
      const y = ((1 - point.y) * height) / 2;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    label.style.left = Math.max(85, Math.min(width - 85, x)) + 'px';
    const y = top >= 110 ? top - 12 : bottom + 42;
    label.style.top = Math.min(height - 34, y) + 'px';
  }
  function hide() {
    if (group.visible) {
      group.visible = ghost.visible = false;
      viewer.requestDraw();
    }
  }
  function reset() {
    hide();
    textures = undefined;
    fill.material.map = plane.material.map = null;
    fill.material.needsUpdate = plane.material.needsUpdate = true;
    generation++;
    release();
    key = '';
  }
  return {
    update,
    highlight,
    hide,
    reset,
    project,
    maxSamples,
    // World position on the upper rim of the currently painted box, including paste previews.
    get rim(): Vec | undefined {
      if (!group.visible || !fill.visible) return;
      return [center.x, center.y + fill.scale.y / 2, center.z - fill.scale.z / 2];
    },
    dispose() {
      reset();
      group.removeFromParent();
      ghost.removeFromParent();
      arrow.dispose();
      wire.dispose();
      conflicts.dispose();
      for (const mesh of [fill, wire, plane, conflicts]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
