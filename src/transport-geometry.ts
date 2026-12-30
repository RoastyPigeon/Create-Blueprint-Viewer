import { Vector3 } from 'three';
import type { TransportEdge } from './transport-routes.ts';

// A belt tunnel branches on the belt beneath it. A frogport hands the package
// over on the chain, not necessarily at the wheel's centre.
export function transportSegment(edge: TransportEdge) {
  const start = edge.fromPoint
    ? new Vector3(...edge.fromPoint)
    : new Vector3(...(edge.fromAnchor ?? edge.from).pos).addScalar(0.5);
  const end = edge.toPoint
    ? new Vector3(...edge.toPoint)
    : new Vector3(...(edge.toAnchor ?? edge.to).pos).addScalar(0.5);
  return [start, end] as const;
}
