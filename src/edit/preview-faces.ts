import { markShell, solidTexture, type PreviewPart } from './preview-shell.ts';
import type { Block } from '../blueprint.ts';
import type { Surface } from '../model-parts.ts';
import type { Vec } from './region.ts';
import { directions, opposite, sides, offset, type Neighborhood } from '../neighborhood.ts';

// Repeated ordinary models share one template. Before merging by texture, keep
// full boundary quads separate only when the opposite side also covers a whole face.
// Test transformed vertices, since blockstate rotations change the actual direction.
type Face = Pick<Surface, 'geometry' | 'cullface' | 'hideAgainst'>;
export function markPreviewFaces(parts: Face[]) {
  const faces = new Map<Face, string>();
  for (const part of parts) {
    if (!part.cullface || part.hideAgainst) continue;
    const p = part.geometry.getAttribute('position');
    if (p.count !== 4) continue;
    for (const side of sides) {
      const step = directions[side];
      const axis = step.findIndex((n) => n !== 0);
      const boundary = step[axis] > 0 ? 1 : 0;
      let corners = 0;
      for (let j = 0; j < 4; j++) {
        if (Math.abs(p.getComponent(j, axis) - boundary) > 1e-5) break;
        const u = p.getComponent(j, (axis + 1) % 3),
          v = p.getComponent(j, (axis + 2) % 3);
        if (Math.min(Math.abs(u), Math.abs(1 - u)) > 1e-5 || Math.min(Math.abs(v), Math.abs(1 - v)) > 1e-5)
          break;
        corners |= 1 << (Math.round(u) + 2 * Math.round(v));
      }
      if (corners === 15) {
        faces.set(part, side);
        break;
      }
    }
  }
  const covered = new Set(faces.values());
  for (const [part, side] of faces) {
    if (covered.has(opposite[side])) part.hideAgainst = directions[side];
  }
}

// Only infer geometry for repeated models. Controller members may have different
// shapes and must keep their own per-block occlusion decisions.
export function preparePreviewFaces(parts: (PreviewPart & Face)[], block?: Block, world?: Neighborhood) {
  if (!block?.nbt && !markShell(parts)) markPreviewFaces(parts.filter((p) => p.cullface && solidTexture(p)));
  if (!block || !world) return;
  let write = 0;
  for (const part of parts) {
    if (part.hideAgainst && world.blockAt(offset(block.pos, part.hideAgainst))) {
      part.geometry.dispose();
      continue;
    }
    part.hideAgainst = undefined;
    parts[write++] = part;
  }
  parts.length = write;
}

// For large selections missing samples must not occlude the samples we actually draw.
export function previewSamples(positions: Vec[]) {
  const present = new Set(positions.map((p) => p.join(',')));
  const visible = new Map<string, Vec[]>();
  return (step?: number[]) => {
    if (!step) return positions;
    const key = step.join(',');
    let result = visible.get(key);
    if (!result) {
      result = positions.filter(
        ([x, y, z]) => !present.has([x + step[0], y + step[1], z + step[2]].join(','))
      );
      visible.set(key, result);
    }
    return result;
  };
}
