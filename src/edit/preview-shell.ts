import type { BufferGeometry, Material, Texture } from 'three';
import type { Vec } from './region.ts';

export interface PreviewPart {
  geometry: BufferGeometry;
  material: Material;
  hideAgainst?: number[];
}
const masks = new WeakMap<Texture, Map<string, boolean>>();

// Ignore unused padding and transparent tiles elsewhere on a connected atlas.
// The renderer already checks the entire image for alpha when decoding it.
export function solidTexture({ material, geometry }: PreviewPart) {
  const map = (material as Material & { map?: Texture }).map;
  if (!map || material.transparent || material.opacity !== 1) return false;
  if (!material.alphaTest) return true;
  const image = map.image as HTMLCanvasElement;
  const uv = geometry.getAttribute('uv');
  if (!image?.getContext || !uv || uv.count !== 4) return false;
  const u = [],
    v = [];
  for (let i = 0; i < 4; i++) {
    u.push(uv.getX(i) * image.width);
    v.push((map.flipY ? 1 - uv.getY(i) : uv.getY(i)) * image.height);
  }
  const x = Math.floor(Math.min(...u) + 1e-5),
    y = Math.floor(Math.min(...v) + 1e-5);
  const right = Math.ceil(Math.max(...u) - 1e-5),
    bottom = Math.ceil(Math.max(...v) - 1e-5);
  if (x < 0 || y < 0 || right > image.width || bottom > image.height || right <= x || bottom <= y)
    return false;
  const key = [x, y, right, bottom].join(',');
  let cache = masks.get(map);
  if (!cache) masks.set(map, (cache = new Map()));
  const old = cache.get(key);
  if (old !== undefined) return old;
  if ((right - x) * (bottom - y) > 65536) return false;
  let pixels;
  try {
    pixels = image.getContext('2d')?.getImageData(x, y, right - x, bottom - y).data;
  } catch {
    return false;
  }
  if (!pixels) return false;
  for (let i = 3; i < pixels.length; i += 4)
    if (pixels[i] !== 255) {
      cache.set(key, false);
      return false;
    }
  cache.set(key, true);
  return true;
}

const axes = [0, 1, 2];
// Reach codes 1..6 represent -X,+X,-Y,+Y,-Z,+Z. Zero is a sealed cell.
const sharedEdge = 7;
const snap = (v: number) => Math.round(v * 1e6) / 1e6;
function rectangle(g: BufferGeometry) {
  const p = g.getAttribute('position');
  if (p.count !== 4 || g.index?.count !== 6) return;
  const points = axes.map((a) => [0, 1, 2, 3].map((i) => snap(p.getComponent(i, a))));
  const low = points.map((v) => Math.min(...v)),
    high = points.map((v) => Math.max(...v));
  if (low.some((n) => n < 0) || high.some((n) => n > 1)) return;
  const a = axes.find((i) => low[i] === high[i]);
  if (a === undefined) return;
  const u = (a + 1) % 3,
    v = (a + 2) % 3;
  // Require the four corners in faceGeometry's order, including rotated models.
  const valid = (i: number, j: number, k: number) =>
    points[i][0] === points[i][j] && points[i][k] === points[i][3] && points[i][0] !== points[i][3];
  if (!((valid(u, 1, 2) && valid(v, 2, 1)) || (valid(u, 2, 1) && valid(v, 1, 2)))) return;
  return { a, u, v, low, high };
}

type Rect = NonNullable<ReturnType<typeof rectangle>>;
type Patch = { side: number; u0: number; u1: number; v0: number; v1: number };

// Coordinate compression keeps even a narrow slit open. Walk from each of the
// six sides. A closed casing admits only shallow, disconnected exterior recesses.
// Ambiguous / large shapes stay on the conservative ordinary-face path.
function shellPatches(rects: Rect[], opaque: boolean[]) {
  const cuts = axes.map((a) =>
    [...new Set([0, 1, ...rects.flatMap((r) => [r.low[a], r.high[a]])])].sort((x, y) => x - y)
  );
  const dims = cuts.map((c) => c.length - 1);
  const stride = [1, dims[0], dims[0] * dims[1]],
    count = stride[2] * dims[2];
  if (count > 4096) return;
  const walls = new Uint8Array(count);
  const planes = rects.map(({ a, u, v, low, high }) => ({
    a,
    u,
    v,
    at: cuts[a].indexOf(low[a]),
    u0: cuts[u].indexOf(low[u]),
    u1: cuts[u].indexOf(high[u]),
    v0: cuts[v].indexOf(low[v]),
    v1: cuts[v].indexOf(high[v]),
  }));
  let work = 0;
  for (const [i, r] of planes.entries()) {
    work += (r.u1 - r.u0) * (r.v1 - r.v0);
    if (work > 32768) return;
    if (!opaque[i]) continue;
    for (let x = r.u0; x < r.u1; x++)
      for (let y = r.v0; y < r.v1; y++) {
        const idx = r.at * stride[r.a] + x * stride[r.u] + y * stride[r.v];
        if (r.at > 0) walls[idx - stride[r.a]] |= 1 << (2 * r.a + 1);
        if (r.at < dims[r.a]) walls[idx] |= 1 << (2 * r.a);
      }
  }
  const reachResult = exteriorReach(walls, cuts, dims, stride);
  if (!reachResult) return;
  return exposedPatches(planes, reachResult, cuts, dims, stride);
}

function exteriorReach(walls: Uint8Array, cuts: number[][], dims: number[], stride: number[]) {
  const count = walls.length,
    reach = new Uint8Array(count);
  const queue: number[] = [];
  for (let i = 0; i < count; i++)
    for (const a of axes) {
      const k = Math.floor(i / stride[a]) % dims[a];
      for (const d of [2 * a, 2 * a + 1]) {
        if (k !== (d & 1 ? dims[a] - 1 : 0) || walls[i] & (1 << d)) continue;
        if (reach[i]) return;
        reach[i] = d + 1;
        queue.push(i);
      }
    }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q],
      side = reach[i] - 1,
      a = side >> 1,
      k = Math.floor(i / stride[a]) % dims[a];
    if ((side & 1 ? 1 - cuts[a][k] : cuts[a][k + 1]) > 0.25) return;
    for (let d = 0; d < 6; d++) {
      if (walls[i] & (1 << d)) continue;
      const b = d >> 1,
        j = Math.floor(i / stride[b]) % dims[b];
      if (j === (d & 1 ? dims[b] - 1 : 0)) continue;
      const next = i + (d & 1 ? 1 : -1) * stride[b];
      if (reach[next] && reach[next] !== reach[i]) return;
      if (!reach[next]) {
        reach[next] = reach[i];
        queue.push(next);
      }
    }
  }
  return reach;
}

// Merge adjacent strips with the same exposure into rectangles before cropping.
function exposedPatches(
  planes: (Omit<Patch, 'side'> & { a: number; u: number; v: number; at: number })[],
  reach: Uint8Array,
  cuts: number[][],
  dims: number[],
  stride: number[]
) {
  const result: Patch[][] = [];
  let patchCount = 0;
  for (const r of planes) {
    const list: Patch[] = [];
    for (let x = r.u0; x < r.u1; x++) {
      let run: Patch | undefined;
      const row: Patch[] = [];
      for (let y = r.v0; y < r.v1; y++) {
        const idx = r.at * stride[r.a] + x * stride[r.u] + y * stride[r.v];
        const l = r.at === 0 ? 2 * r.a + 1 : reach[idx - stride[r.a]];
        const h = r.at === dims[r.a] ? 2 * r.a + 2 : reach[idx];
        // A thin edge can be seen from two sides. A single neighbor cannot hide it.
        const side = l && h && l !== h ? sharedEdge : l || h;
        if (!side) {
          run = undefined;
          continue;
        }
        if (run && run.side === side - 1) {
          run.v1 = y + 1;
          continue;
        }
        run = { side: side - 1, u0: x, u1: x + 1, v0: y, v1: y + 1 };
        row.push(run);
      }
      for (const span of row) {
        const prev = list.find(
          (p) => p.side === span.side && p.u1 === x && p.v0 === span.v0 && p.v1 === span.v1
        );
        if (prev) prev.u1 = x + 1;
        else {
          if (list.length >= 12 || ++patchCount > 256) return;
          list.push(span);
        }
      }
    }
    for (const p of list) {
      p.u0 = cuts[r.u][p.u0];
      p.u1 = cuts[r.u][p.u1];
      p.v0 = cuts[r.v][p.v0];
      p.v1 = cuts[r.v][p.v1];
    }
    result.push(list);
  }
  return result;
}

// Crop a through-part to the exposed ends without stretching the UVs.
function crop(g: BufferGeometry, r: Rect, p: Patch) {
  const result = g.clone(),
    pos = result.getAttribute('position'),
    uv = result.getAttribute('uv'),
    src = g.getAttribute('uv');
  for (const [a, min, max] of [
    [r.u, p.u0, p.u1],
    [r.v, p.v0, p.v1],
  ]) {
    const flip = snap(pos.getComponent(0, a)) === snap(pos.getComponent(1, a)) ? 2 : 1;
    for (let i = 0; i < 4; i++) {
      const prev = snap(pos.getComponent(i, a)),
        value = prev === r.low[a] ? min : max;
      const t = (value - prev) / ((prev === r.low[a] ? r.high[a] : r.low[a]) - prev);
      pos.setComponent(i, a, value);
      uv.setXY(
        i,
        uv.getX(i) + t * (src.getX(i ^ flip) - src.getX(i)),
        uv.getY(i) + t * (src.getY(i ^ flip) - src.getY(i))
      );
    }
  }
  result.boundingBox = result.boundingSphere = null;
  return result;
}

export function markShell(parts: PreviewPart[]) {
  if (parts.length < 6 || parts.length > 192 || parts.some((p) => p.hideAgainst)) return false;
  const rects: Rect[] = [];
  for (const part of parts) {
    const r = rectangle(part.geometry);
    if (!r || !part.geometry.hasAttribute('uv')) return false;
    rects.push(r);
  }
  const patches = shellPatches(rects, parts.map(solidTexture));
  if (!patches) return false;
  const output: PreviewPart[] = [];
  for (const [i, part] of parts.entries()) {
    const r = rects[i];
    let keep = false;
    for (const p of patches[i]) {
      const step: Vec = [0, 0, 0];
      if (p.side < 6) step[p.side >> 1] = p.side & 1 ? 1 : -1;
      const whole =
        r.low[r.u] === p.u0 && r.high[r.u] === p.u1 && r.low[r.v] === p.v0 && r.high[r.v] === p.v1;
      keep ||= whole;
      output.push({
        ...part,
        geometry: whole ? part.geometry : crop(part.geometry, r, p),
        hideAgainst: p.side < 6 ? step : undefined,
      });
    }
    if (!keep) part.geometry.dispose();
  }
  parts.splice(0, parts.length, ...output);
  return true;
}
