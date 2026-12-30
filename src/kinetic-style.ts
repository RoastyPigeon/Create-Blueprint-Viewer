import { Color } from 'three';
import type { Segment } from './kinetic-paths.ts';

/** Size factor of every fixed-size mark (rings, bars, dials, tags). */
export const GAUGE_SCALE = 1.35;
export const UNREACHED = new Color(0x5d6974),
  CONFLICT = new Color(0xff2d55),
  SOURCE = new Color(0xffffff),
  ISOLATED = new Color(0x7d8994),
  OVERSTRESSED = new Color(0xd9443f),
  DYNAMIC = new Color(0x9aa7b3);
export function networkColor(index: number) {
  return new Color().setHSL(((index - 1) * 0.381966 + 0.55) % 1, 0.83, 0.67, 'srgb');
}
export const structureBorder = { color: new Color(0xffd36b), normal: 0.045, selected: 0.06 };
export interface Stroke {
  segments: Segment[];
  width: number;
  color: Color;
  network: number;
}

// Draw contours first so a projected edge cannot interrupt a transmission path.
export const EDGE_LAYER = 1,
  SYMBOL_LAYER = 3,
  DISC_LAYER = 4,
  GEAR_LINK_LAYER = 5,
  FAN_LAYER = 6,
  LABEL_LAYER = 7;
