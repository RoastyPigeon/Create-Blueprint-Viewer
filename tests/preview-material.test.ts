import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoxGeometry,
  BufferGeometry,
  MeshLambertMaterial,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderLib,
  Texture,
  type Material,
  type WebGLRenderer,
} from 'three';
import type { Viewer } from '../src/renderer.ts';
import type { Resources } from '../src/resources.ts';
import { regionOverlay } from '../src/edit/region-overlay.ts';
import { previewMaterial } from '../src/edit/preview-material.ts';

test('放大或切换模型时，尺寸标签避开伸出方块的部分，恢复普通模型后不留空隙', async () => {
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0.5, 0.5, 6);
  camera.updateMatrixWorld();
  const base = new MeshLambertMaterial();
  const scene = new Scene();
  const annotations = new Scene();
  const overlay = regionOverlay({
    scene,
    annotations,
    camera,
    renderer: { domElement: { clientWidth: 800, clientHeight: 800 } },
    requestDraw() {},
    async selectionTexture() {},
    async previewParts({ name }: { name: string }) {
      const height = name === 'create:large_cogwheel' ? 1.8 : 1;
      return [{ material: base, geometry: new BoxGeometry(1, height, 1).translate(0.5, 0.5, 0.5) }];
    },
  } as unknown as Viewer);
  const label = { style: {} } as HTMLElement;
  const res = { connectedAtlases: { forState: () => new Map() } } as unknown as Resources;
  const y = async (name: string) => {
    overlay.update({ min: [0, 0, 0], size: [1, 1, 1] }, [], { name, properties: {} }, res);
    await Promise.resolve();
    overlay.project(label);
    assert.equal(label.hidden, false);
    return parseFloat(label.style.top);
  };
  const before = await y('minecraft:stone');
  const tall = await y('create:large_cogwheel');
  assert.ok(tall < before - 60);
  camera.zoom = 1.2;
  camera.updateProjectionMatrix();
  assert.ok((await y('create:large_cogwheel')) < tall);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  assert.equal(await y('minecraft:stone'), before);
  assert.ok(scene.children[0].visible && annotations.children[0].visible);
  overlay.hide();
  assert.equal(scene.children[0].visible, false);
  assert.equal(annotations.children[0].visible, false);
  await y('minecraft:stone');
  assert.ok(scene.children[0].visible && annotations.children[0].visible);
  overlay.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(annotations.children.length, 0);
  base.dispose();
});

test('实体预览保留深度写入，淡化只作用于预览着色，不污染落地材质', () => {
  const texture = new Texture();
  for (const [base, shader] of [
    [new MeshLambertMaterial({ map: texture }), ShaderLib.lambert],
    [new MeshBasicMaterial({ map: texture }), ShaderLib.basic],
  ] as const) {
    const preview = previewMaterial(base, new BufferGeometry());
    assert.notEqual(preview, base);
    assert.equal(preview.transparent, false);
    assert.equal(preview.opacity, 1);
    assert.equal(preview.depthWrite, true);
    assert.equal(preview.depthTest, true);
    assert.equal((preview as MeshBasicMaterial).map, texture);
    const params = { fragmentShader: shader.fragmentShader } as Parameters<Material['onBeforeCompile']>[0];
    preview.onBeforeCompile(params, {} as WebGLRenderer);
    assert.match(params.fragmentShader, /outgoingLight = mix\(outgoingLight,.*\n#include <opaque_fragment>/);
    assert.notEqual(preview.customProgramCacheKey(), base.customProgramCacheKey());
    params.fragmentShader = shader.fragmentShader;
    base.onBeforeCompile(params, {} as WebGLRenderer);
    assert.equal(params.fragmentShader, shader.fragmentShader);
    preview.dispose();
    base.dispose();
  }
  texture.dispose();
});

test('调试网络已给同材质着色时，手持模型只使用自己实际携带的颜色', () => {
  const base = new MeshLambertMaterial({ vertexColors: true });
  const geometry = new BoxGeometry();
  const plain = previewMaterial(base, geometry);
  assert.equal(plain.vertexColors, false);
  assert.equal(base.vertexColors, true);
  geometry.setAttribute('color', geometry.getAttribute('normal').clone());
  const colored = previewMaterial(base, geometry);
  assert.equal(colored.vertexColors, true);
  plain.dispose();
  colored.dispose();
  geometry.dispose();
  base.dispose();
});

test('玻璃和镂空模型保留各自的透明、裁剪和深度规则', () => {
  for (const rules of [
    { transparent: true, opacity: 0.56, depthWrite: false, alphaTest: 0 },
    { transparent: false, opacity: 1, depthWrite: true, alphaTest: 0.5 },
  ]) {
    const base = new MeshLambertMaterial(rules);
    const preview = previewMaterial(base, new BufferGeometry());
    for (const k of ['transparent', 'opacity', 'depthWrite', 'alphaTest'] as const)
      assert.equal(preview[k], rules[k]);
    preview.dispose();
    base.dispose();
  }
});
