import type { Ray } from 'three';
import type { Action, Face } from './region.ts';

type Aim = { x: number; y: number } | Ray;

const pointerTolerance = 6;
// Equivalent to six pixels of mouse travel at the current walk sensitivity.
// Also allow slight camera settling (one texture pixel on a block).
const viewTolerance = pointerTolerance * 0.0025;
const positionTolerance = 1 / 16;

// The desktop cursor moves across the canvas. In first person the crosshair
// stays at the centre, so compare the view rays instead of its screen pixels.
function sameAim(start: Aim, now: Aim) {
  if ('direction' in start) {
    return (
      'direction' in now &&
      start.origin.distanceToSquared(now.origin) < positionTolerance ** 2 &&
      start.direction.distanceToSquared(now.direction) < viewTolerance ** 2
    );
  }
  return 'x' in now && Math.hypot(start.x - now.x, start.y - now.y) < pointerTolerance;
}

export function regionFace() {
  let face: Face | undefined,
    wheelAt: Aim | undefined,
    locked = false;
  return {
    get current() {
      return face;
    },
    get locked() {
      return locked;
    },
    label(action: Action) {
      const axis = face ? ' · ' + 'XYZ'[face.axis] + (face.side === 1 ? '+' : '−') : '';
      return (action === 'move' ? '移动' : '调大小') + axis + (locked ? ' · 已锁面' : '');
    },
    // Keep the first wheel target even if the box passes through the pointer.
    // Compare against the original aim so small, deliberate motions accumulate.
    hover(aim: Aim, pick: () => Face | undefined, scrolling = false) {
      if (locked || (wheelAt && sameAim(wheelAt, aim))) return false;
      const next = pick();
      wheelAt = scrolling && next ? aim : undefined;
      if (face?.axis === next?.axis && face?.side === next?.side) return false;
      face = next;
      return true;
    },
    lock() {
      if (locked || !face) return false;
      locked = true;
      return true;
    },
    changeMode() {
      wheelAt = undefined;
    },
    reset() {
      face = wheelAt = undefined;
      locked = false;
    },
  };
}
