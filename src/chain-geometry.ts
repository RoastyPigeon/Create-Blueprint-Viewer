import { Line3, Vector3 } from 'three';
import type { Block } from './blueprint.ts';
import { plain } from './nbt.ts';
import { savedPosition } from './saved-position.ts';

type Vec = Block['pos'];
const up = new Vector3(0, 1, 0);
export const wheelCenter = (pos: Vec) => new Vector3(...pos).add(new Vector3(0.5, 6 / 16, 0.5));
export const wheelPoint = (pos: Vec, degrees: number) =>
  wheelCenter(pos).add(new Vector3(0, 0, 0.875).applyAxisAngle(up, (degrees * Math.PI) / 180));

/** One outgoing strand per wheel. Rendering, aiming and a saved port must agree on the offset. */
export function chainSpan(pos: Vec, delta: Vec, flipped: boolean) {
  const angle = Math.atan2(delta[0], delta[2]),
    off = ((35 * Math.PI) / 180) * (flipped ? -1 : 1);
  const start = wheelCenter(pos),
    end = start.clone().add(new Vector3(...delta));
  start.add(new Vector3(0, 0, 1.25).applyAxisAngle(up, angle - off));
  end.add(new Vector3(0, 0, 1.25).applyAxisAngle(up, angle + Math.PI + off));
  return new Line3(start, end);
}

export interface PortAnchor {
  point: Vector3;
  progress: number;
  connection?: Vec;
  flipped: boolean;
}

/** Use the actual picked surface. A rendered strand belongs to its starting wheel, even many blocks away. */
export function portAnchor(block: Block, hit?: Vector3): PortAnchor {
  const n = plain(block.nbt),
    flipped = Number(n?.Speed) < 0;
  const center = wheelCenter(block.pos),
    p = hit ?? center;
  let nearest = 0.175 ** 2,
    segment: PortAnchor | undefined;
  if (hit && Array.isArray(n?.Connections))
    for (const v of n.Connections) {
      const d = savedPosition(v) as Vec | undefined;
      if (!d || !d.some(Boolean)) continue;
      const span = chainSpan(block.pos, d, flipped),
        length = span.distance();
      const point = span.closestPointToPoint(p, true, new Vector3());
      const distance = p.distanceToSquared(point);
      if (distance >= nearest || length < 1e-6) continue;
      nearest = distance;
      // Create ChainConveyorOBB snaps a port to a discrete link along the strand.
      const margin = length - Math.round(Math.hypot(...d) - 3);
      const at = Math.min(length - 2 * margin, Math.max(0, point.distanceTo(span.start) - margin));
      const progress = Math.min(length, Math.max(0, Math.round(at) + margin + 0.025));
      segment = { point: span.at(progress / length, point), progress, flipped, connection: d };
    }
  if (segment) return segment;
  const progress = (Math.round((Math.atan2(p.x - center.x, p.z - center.z) * 4) / Math.PI) * 45 + 360) % 360;
  return { point: wheelPoint(block.pos, progress), progress, flipped };
}
