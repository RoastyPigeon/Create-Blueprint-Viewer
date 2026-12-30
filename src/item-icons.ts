import { IconCache } from './ui/icon-cache.ts';
import * as THREE from 'three';
import { itemIconSurfaces } from './recipe-boards.ts';
import type { Resources } from './resources.ts';
import { fluidTexture } from './fluid-icons.ts';
import { parsePotionItem, potionColor } from './potion-mixing.ts';
/** Icon size: 4 pixels per texel of a 16 px item, so halving it for display stays sharp. */
const S = 64;
// One-shot icons reuse the viewer's WebGL context. Only small PNG strings are cached.
export class ItemIcons {
  // Immutable PNG URLs may outlive the frame. Keep in-flight work local to its renderer.
  urls = new Map<string, string>();
  private resources?: Resources;
  private generation = 0;
  private cache = new IconCache(96);
  private renderer: THREE.WebGLRenderer;
  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
  }
  reset(resources?: Resources, urls = new Map<string, string>()) {
    this.urls = urls;
    this.resources = resources;
    this.generation++;
    this.cache.clear();
  }
  icon(id: string, pixels = S) {
    const res = this.resources,
      generation = this.generation;
    if (!res) return Promise.resolve(undefined);
    const key = pixels + ':' + id,
      cached = this.urls.get(key);
    if (cached) return Promise.resolve(cached);
    return this.cache.get(key, async () => {
      const url = await (id.startsWith('fluid:')
        ? this.fluid(id.slice(6), res)
        : this.render(id, res, generation, pixels));
      if (this.generation !== generation) return;
      if (url && url.length <= 32768) {
        if (this.urls.size >= 96) this.urls.delete(this.urls.keys().next().value!);
        this.urls.set(key, url);
      }
      return url;
    });
  }
  /** A fluid as JEI shows it: one frame of its still texture filling the slot, tinted. */
  private async fluid(id: string, res: Resources) {
    const found = fluidTexture(id, res),
      bytes = found && res.files.get(found.texture);
    if (!found || !bytes) return;
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    try {
      const side = Math.min(bitmap.width, bitmap.height),
        canvas = document.createElement('canvas');
      canvas.width = canvas.height = S;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      // Inset by one texel of the 16 px slot, like the item frame of a JEI fluid slot.
      const pad = S / 16;
      ctx.drawImage(bitmap, 0, 0, side, side, pad, pad, S - 2 * pad, S - 2 * pad);
      if (found.color !== undefined) {
        const image = ctx.getImageData(0, 0, S, S),
          d = image.data,
          r = ((found.color >> 16) & 255) / 255,
          g = ((found.color >> 8) & 255) / 255,
          b = (found.color & 255) / 255;
        for (let i = 0; i < d.length; i += 4) {
          d[i] *= r;
          d[i + 1] *= g;
          d[i + 2] *= b;
        }
        ctx.putImageData(image, 0, 0);
      }
      return canvas.toDataURL('image/png');
    } finally {
      bitmap.close();
    }
  }
  private async render(id: string, res: Resources, generation: number, requestedPixels: number) {
    // A potion bottle ("minecraft:potion@minecraft:swiftness"): the bottle item with its liquid in the potion's colour.
    const potion = parsePotionItem(id),
      surfaces = itemIconSurfaces(
        id.includes('@') && !id.startsWith('fluid:') ? id.slice(0, id.indexOf('@')) : id,
        res,
        'gui',
        potion && potionColor(potion.potion, res.potionColors)
      ),
      materials: THREE.Material[] = [],
      textures: THREE.Texture[] = [],
      bitmaps: ImageBitmap[] = [],
      scene = new THREE.Scene();
    let target: THREE.WebGLRenderTarget | undefined;
    // Project model edges directly onto the target pixel grid. Flat sprites keep their integer texel scale.
    const size = surfaces.every((p) => p.unlit) ? S : requestedPixels;
    try {
      const maps = new Map<string, THREE.Texture>();
      for (const p of surfaces) {
        if (generation !== this.generation) return;
        let map = maps.get(p.texture);
        if (!map) {
          const bytes = res.files.get(p.texture);
          if (!bytes) throw Error('Missing item texture');
          const bitmap = await createImageBitmap(
            new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' })
          );
          bitmaps.push(bitmap);
          if (generation !== this.generation) return;
          const canvas = document.createElement('canvas'),
            meta = res.files.has(p.texture + '.mcmeta')
              ? res.json(p.texture + '.mcmeta').animation
              : undefined;
          canvas.width = meta?.width ?? bitmap.width;
          canvas.height = meta ? (meta.height ?? canvas.width) : bitmap.height;
          canvas
            .getContext('2d')!
            .drawImage(bitmap, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
          map = new THREE.CanvasTexture(canvas);
          map.colorSpace = THREE.SRGBColorSpace;
          map.magFilter = map.minFilter = THREE.NearestFilter;
          map.generateMipmaps = false;
          textures.push(map);
          maps.set(p.texture, map);
        }
        const options = {
            map,
            color: p.color ?? (p.tinted ? 0x8fbc65 : 0xffffff),
            side: THREE.DoubleSide,
            alphaTest: 0.1,
          },
          material = p.unlit ? new THREE.MeshBasicMaterial(options) : new THREE.MeshLambertMaterial(options);
        materials.push(material);
        scene.add(new THREE.Mesh(p.geometry, material));
      }
      if (generation !== this.generation) return;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x68717c, 2.6));
      const light = new THREE.DirectionalLight(0xffffff, 1.3);
      light.position.set(-2, 3, 4);
      scene.add(light);
      // The game's GUI slot: one unit around the origin after the model's gui display transform, so a button stays smaller than a block.
      const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.01, 100);
      camera.position.set(0, 0, 10);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      target = new THREE.WebGLRenderTarget(size, size, {
        samples: Math.min(4, this.renderer.capabilities.maxSamples),
      });
      target.texture.colorSpace = THREE.SRGBColorSpace;
      const previous = this.renderer.getRenderTarget(),
        color = this.renderer.getClearColor(new THREE.Color()),
        alpha = this.renderer.getClearAlpha(),
        autoClear = this.renderer.autoClear,
        pixels = new Uint8Array(size * size * 4);
      try {
        this.renderer.autoClear = true;
        this.renderer.setClearColor(0, 0);
        this.renderer.setRenderTarget(target);
        this.renderer.render(scene, camera);
        this.renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      } finally {
        this.renderer.setRenderTarget(previous);
        this.renderer.setClearColor(color, alpha);
        this.renderer.autoClear = autoClear;
      }
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d')!,
        image = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++)
        image.data.set(pixels.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      ctx.putImageData(image, 0, 0);
      return canvas.toDataURL('image/png');
    } finally {
      target?.dispose();
      surfaces.forEach((p) => p.geometry.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      bitmaps.forEach((b) => b.close());
      scene.clear();
    }
  }
}
