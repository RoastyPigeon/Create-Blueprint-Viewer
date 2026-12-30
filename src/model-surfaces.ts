// Shared primitive meshes. Do not import block decoration or model assembly here.
import { BufferGeometry, Float32BufferAttribute, Mesh } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { location, type Resources, type Model, type ModelUse, type Element } from './resources.ts';
import { faceGeometry, transformGeometry } from './geometry.ts';
import type { State } from './blueprint.ts';
import type { SignText } from './sign-text.ts';
import type { ValueLabel } from './diode-display.ts';
import { PREVIEW_WATER_COLOR } from './fluids.ts';
import { isFilterFace } from './machine-filter-slots.ts';

export interface Surface {
  filterFace?: boolean;
  geometry: BufferGeometry;
  texture: string;
  tinted?: boolean;
  translucent?: boolean;
  color?: number;
  opacity?: number;
  emissive?: boolean;
  hideAgainst?: number[];
  cullface?: string;
  unlit?: boolean;
  frontOnly?: boolean;
  label?: SignText;
  valueLabel?: ValueLabel;
}
function read(res: Resources, path: string) {
  const bytes = res.files.get(path);
  if (!bytes) throw new Error(`缺少资源：${path}`);
  return new TextDecoder().decode(bytes);
}
function objSurfaces(model: Model, use: ModelUse, res: Resources): Surface[] {
  if (!model.model) throw new Error('OBJ 模型未指定文件');
  const [ns, path] = model.model.split(':');
  const objPath = `assets/${ns}/${path}`,
    source = read(res, objPath),
    materials = new Map<string, string>();
  for (const match of source.matchAll(/^mtllib\s+(.+)$/gm)) {
    const file = match[1].trim();
    const mtlPath = file.includes(':')
      ? location(file, '', '').replace('//', '/')
      : objPath.slice(0, objPath.lastIndexOf('/') + 1) + file;
    let name = '';
    for (const line of read(res, mtlPath).split(/\r?\n/)) {
      if (line.startsWith('newmtl ')) name = line.slice(7).trim();
      if (line.startsWith('map_Kd ')) materials.set(name, line.slice(7).trim());
    }
  }
  const object = new OBJLoader().parse(source),
    out: Surface[] = [];
  try {
    object.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      const original = child.geometry as BufferGeometry,
        mats = Array.isArray(child.material) ? child.material : [child.material];
      const groups = original.groups.length
        ? original.groups
        : [{ start: 0, count: original.getAttribute('position').count, materialIndex: 0 }];
      for (const group of groups) {
        const ref = materials.get(mats[group.materialIndex ?? 0].name);
        if (!ref) throw new Error(`OBJ 材质缺少贴图：${mats[group.materialIndex ?? 0].name}`);
        const texture = res.texture(model, ref),
          geometry = new BufferGeometry();
        for (const attr of ['position', 'normal', 'uv']) {
          const a = original.getAttribute(attr);
          if (!a) continue;
          const values = Array.from(
            a.array.slice(group.start * a.itemSize, (group.start + group.count) * a.itemSize)
          );
          if (attr === 'uv' && !model.flip_v)
            for (let i = 1; i < values.length; i += 2) values[i] = 1 - values[i];
          geometry.setAttribute(attr, new Float32BufferAttribute(values, a.itemSize));
        }
        geometry.setIndex(Array.from({ length: group.count }, (_, i) => i));
        out.push({ geometry: transformGeometry(geometry, use), texture });
      }
    });
    return out;
  } catch (error) {
    out.forEach((p) => p.geometry.dispose());
    throw error;
  } finally {
    object.traverse((child) => {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}
export function modelSurfaces(model: Model, use: ModelUse, res: Resources, depth = 0): Surface[] {
  if (depth > 16) throw new Error('组合模型层数过多');
  if (model.loader === 'forge:obj' || model.loader === 'neoforge:obj') return objSurfaces(model, use, res);
  if (model.loader === 'forge:composite' || model.loader === 'neoforge:composite') {
    const out: Surface[] = [];
    try {
      for (const child of Object.values(model.children ?? {})) {
        const parent = child.parent ? res.model(child.parent) : {};
        // Each child owns its texture bindings; siblings must not overwrite one another.
        out.push(
          ...modelSurfaces(
            { ...parent, ...child, textures: { ...model.textures, ...parent.textures, ...child.textures } },
            use,
            res,
            depth + 1
          )
        );
      }
      return out;
    } catch (error) {
      out.forEach((p) => p.geometry.dispose());
      throw error;
    }
  }
  if (model.loader) throw new Error(`尚未支持自定义模型：${model.loader}`);
  const out: Surface[] = [];
  try {
    for (const e of model.elements ?? [])
      for (const [direction, face] of Object.entries(e.faces)) {
        const texture = res.texture(model, face.texture);
        const tinted = face.tintindex !== undefined && face.tintindex >= 0;
        const stainedGlass =
          /^assets\/minecraft\/textures\/block\/[a-z_]+_stained_glass(?:_pane_top)?\.png$/.test(texture);
        const water =
          tinted && /^assets\/minecraft\/textures\/block\/water_(?:still|flow|overlay)\.png$/.test(texture);
        out.push({
          geometry: faceGeometry(e, direction, use),
          filterFace: isFilterFace(face.texture, texture),
          texture,
          cullface: face.cullface,
          tinted,
          color: water ? PREVIEW_WATER_COLOR : undefined,
          frontOnly: stainedGlass || undefined,
          translucent: stainedGlass || model.render_type === 'minecraft:translucent',
        });
      }
    return out;
  } catch (error) {
    out.forEach((p) => p.geometry.dispose());
    throw error;
  }
}

export function entityCube(
  from: number[],
  size: number[],
  u: number,
  v: number,
  texture: string,
  atlasHeight = 64
): Element {
  const [dx, dy, dz] = size;
  const uv: Record<string, number[]> = {
    west: [u, v + dz, u + dz, v + dz + dy],
    north: [u + dz, v + dz, u + dz + dx, v + dz + dy],
    east: [u + dz + dx, v + dz, u + 2 * dz + dx, v + dz + dy],
    south: [u + 2 * dz + dx, v + dz, u + 2 * dz + 2 * dx, v + dz + dy],
    down: [u + dz, v, u + dz + dx, v + dz],
    up: [u + dz + dx, v + dz, u + dz + 2 * dx, v],
  };
  for (const side of ['west', 'east', 'north', 'south']) {
    const [u, v, U, V] = uv[side];
    uv[side] = [U, V, u, v];
  }
  return {
    from,
    to: from.map((a, i) => a + size[i]),
    faces: Object.fromEntries(
      Object.entries(uv).map(([d, coords]) => [
        d,
        { texture, uv: coords.map((n, i) => (n * 16) / (i % 2 ? atlasHeight : 64)) },
      ])
    ),
  };
}

// Vanilla ChestRenderer layer dimensions, with ModelPart's 64 x 64 unfolded UV layout.
export function chest(state: State, res: Resources): Surface[] {
  const type = state.properties.type ?? 'single',
    double = type !== 'single',
    left = type === 'left';
  // LayerDefinitions binds CHEST_DOUBLE_LEFT to the 0..15 layer, RIGHT to 1..16.
  const x = double && left ? 0 : 1,
    w = double ? 15 : 14;
  const texture = `minecraft:entity/chest/${state.name === 'minecraft:trapped_chest' ? 'trapped' : state.name === 'minecraft:ender_chest' ? 'ender' : 'normal'}${double ? '_' + type : ''}`;
  const use: ModelUse = {
    model: '',
    y: { south: 0, west: 90, north: 180, east: 270 }[state.properties.facing] ?? 0,
  };
  const box = (from: number[], size: number[], u: number, v: number) =>
    entityCube(from, size, u, v, '#chest');
  return modelSurfaces(
    {
      textures: { chest: texture },
      elements: [
        box([x, 0, 1], [w, 10, 14], 0, 19),
        box([x, 9, 1], [w, 5, 14], 0, 0),
        box([double ? (left ? 0 : 15) : 7, 7, 15], [double ? 1 : 2, 4, 1], 0, 0),
      ],
    },
    use,
    res
  );
}
