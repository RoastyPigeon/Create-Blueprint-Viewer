import { MeshBasicMaterial, Texture } from 'three';
import assert from 'node:assert/strict';
import test from 'node:test';
import { faceGeometry } from '../src/geometry.ts';
import { sides } from '../src/neighborhood.ts';
import { connectedPreview } from '../src/edit/preview-models.ts';
import { preparePreviewFaces, previewSamples } from '../src/edit/preview-faces.ts';
import { markShell, solidTexture, type PreviewPart } from '../src/edit/preview-shell.ts';

function face(name: string, side: string, from = [0, 0, 0], to = [16, 16, 16], rotation = 0): PreviewPart {
  const geometry = faceGeometry({ from, to, faces: { [side]: { texture: name } } }, side, {
    model: 'unused',
    y: rotation,
  });
  const material = new MeshBasicMaterial({ map: new Texture() });
  material.name = name;
  return { geometry, material };
}
function box(name: string, from: number[], to: number[]) {
  return sides.map((s) => face(name, s, from, to));
}
function shell(gap = 0) {
  const panels = sides.filter((d) => d !== 'south').map((side) => face('panel', side));
  panels.push(
    face('strip', 'south', [0, 0, 0], [7, 16, 16]),
    face('strip', 'south', [7 + gap, 0, 0], [16, 16, 16])
  );
  return [...panels, ...box('core', [5, 5, 5], [11, 11, 11])];
}
test('unregistered casing with split faces, no cullface hints, no hidden core', () => {
  const positions: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 1],
  ];
  const { world } = connectedPreview(
    { name: 'addon:unlisted_housing', properties: {} },
    [1, 1, 2],
    positions
  );
  const parts = shell();
  preparePreviewFaces(parts, world.blueprint.blocks[0], world);
  assert.deepEqual(
    parts.map((p) => p.material.name),
    Array(5).fill('panel')
  );
  const template = shell();
  preparePreviewFaces(template);
  assert.equal(template.length, 7);
  assert.equal(
    template.reduce((n, p) => n + previewSamples(positions)(p.hideAgainst).length, 0),
    11
  );
  const sparse = previewSamples([
    [0, 0, 0],
    [0, 0, 2],
  ]);
  assert.equal(
    template.reduce((n, p) => n + sparse(p.hideAgainst).length, 0),
    14
  );
});
test('oversized and tilted meshes skip shell inference', () => {
  const parts = shell();
  parts[0].geometry.rotateX(Math.PI / 4);
  assert.equal(markShell(parts), false);
  assert.equal(markShell(Array.from({ length: 193 }, () => face('surface', 'up'))), false);
});
test('glass, a subpixel slit, cutout texture, missing map or incomplete face keep the core', () => {
  for (const mode of ['glass', 'slit', 'cutout', 'missing', 'open']) {
    const parts = shell(mode === 'slit' ? 0.005 : 0);
    const mat = parts[5].material as MeshBasicMaterial;
    if (mode === 'glass') mat.transparent = true;
    if (mode === 'cutout') {
      mat.alphaTest = 0.1;
      mat.map!.image = {
        width: 16,
        height: 16,
        getContext: () => ({ getImageData: () => ({ data: [255, 255, 255, 0] }) }),
      };
    }
    if (mode === 'missing') mat.map = null;
    if (mode === 'open') parts.splice(5, 1);
    preparePreviewFaces(parts);
    assert.equal(parts.filter((p) => p.material.name === 'core').length, 6, mode);
  }
});
test('atlas padding outside the UV rectangle never opens the casing', () => {
  const p = face('strip', 'south', [0, 0, 0], [8, 16, 16]);
  const mat = p.material as MeshBasicMaterial;
  mat.alphaTest = 0.1;
  mat.map!.image = {
    width: 16,
    height: 16,
    getContext: () => ({
      getImageData: (x: number, y: number, w: number, h: number) => ({
        data: [0, 0, 0, x === 0 && y === 0 && w === 8 && h === 16 ? 255 : 0],
      }),
    }),
  };
  assert.equal(solidTexture(p), true);
  mat.opacity = 0.5;
  assert.equal(solidTexture(p), false);
});
test('recessed caps clip a shaft to visible collars and preserve UV scale', () => {
  const parts = box('tube', [6, 0, 6], [10, 16, 10]);
  for (const side of ['east', 'west', 'north', 'south']) parts.push(face('outer', side));
  for (const y of [0, 15]) {
    const s = y ? 'up' : 'down';
    parts.push(face('plate', s, [0, 1, 0], [16, 15, 16]));
    for (const [x, z, X, Z] of [
      [0, 0, 16, 2],
      [0, 14, 16, 16],
      [0, 2, 2, 14],
      [14, 2, 16, 14],
    ])
      parts.push(face('rim', s, [x, y, z], [X, y + 1, Z]));
  }
  assert.ok(markShell(parts));
  const tube = parts.filter((p) => p.material.name === 'tube');
  assert.equal(tube.length, 10);
  for (const { geometry, hideAgainst } of tube) {
    assert.ok(hideAgainst?.[1]);
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    assert.ok(b.max.y <= 1 / 16 || b.min.y >= 15 / 16);
    if (b.min.y !== b.max.y) {
      const uv = geometry.getAttribute('uv');
      const v = [0, 1, 2, 3].map((i) => uv.getY(i));
      assert.equal(Math.max(...v) - Math.min(...v), 1 / 16);
    }
  }
});
test('full enclosure with neighbors on all six sides produces no placeholder faces', () => {
  const { world } = connectedPreview(
    { name: 'other:unknown', properties: {} },
    [3, 3, 3],
    [
      [1, 1, 1],
      [0, 1, 1],
      [2, 1, 1],
      [1, 0, 1],
      [1, 2, 1],
      [1, 1, 0],
      [1, 1, 2],
    ]
  );
  const parts = shell();
  preparePreviewFaces(parts, world.blueprint.blocks[0], world);
  assert.equal(parts.length, 0);
});
