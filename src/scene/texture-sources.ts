import type { Resources } from '../resources.ts';

type Pixels = { source: HTMLCanvasElement; cutout: boolean };

async function decode(res: Resources, path: string, bytes: Uint8Array): Promise<Pixels> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
  try {
    const source = document.createElement('canvas');
    const meta = res.files.has(path + '.mcmeta') ? (res.json(path + '.mcmeta').animation ?? {}) : undefined;
    source.width = meta?.width ?? bitmap.width;
    source.height = meta ? (meta.height ?? source.width) : bitmap.height;
    const context = source.getContext('2d')!;
    context.drawImage(bitmap, 0, 0, source.width, source.height, 0, 0, source.width, source.height);
    const pixels = context.getImageData(0, 0, source.width, source.height).data;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return { source, cutout: true };
    return { source, cutout: false };
  } finally {
    bitmap.close();
  }
}

// Only the owning document creates canvases. Never cache child frames, promises or GPU objects.
// Keep weak identities because a small file may be a view into an entire resource archive.
export class TextureSources {
  private entries = new Map<
    string,
    {
      bytes: WeakRef<Uint8Array>;
      meta?: WeakRef<Uint8Array>;
      pixels: Pixels;
      size: number;
    }
  >();
  private used = 0;
  private generation = 0;
  private decoder: typeof decode;

  constructor(decoder = decode) {
    this.decoder = decoder;
  }

  clear() {
    this.generation++;
    this.used = 0;
    this.entries.clear();
  }

  private remove(key: string) {
    this.used -= this.entries.get(key)?.size ?? 0;
    this.entries.delete(key);
  }

  async read(res: Resources, path: string, bytes: Uint8Array): Promise<Pixels> {
    const meta = res.files.get(path + '.mcmeta');
    const hit = this.entries.get(path);
    if (hit && hit.bytes.deref() === bytes && (hit.meta ? hit.meta.deref() === meta && !!meta : !meta)) {
      this.entries.delete(path);
      this.entries.set(path, hit);
      return hit.pixels;
    }

    const generation = this.generation;
    const pixels = await this.decoder(res, path, bytes);
    const size = pixels.source.width * pixels.source.height * 4;
    const budget = 4 * 1024 * 1024;
    if (generation !== this.generation || size > budget) return pixels;
    this.remove(path);
    while (this.used + size > budget || this.entries.size >= 128)
      this.remove(this.entries.keys().next().value!);
    this.entries.set(path, { bytes: new WeakRef(bytes), meta: meta && new WeakRef(meta), pixels, size });
    this.used += size;
    return pixels;
  }
}
