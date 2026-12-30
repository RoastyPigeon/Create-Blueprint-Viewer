import type {Material} from 'three';
export function ghostOpacity(value:number){return Number.isFinite(value)?Math.max(0,Math.min(1,value)):.12;}
// Ghost geometry is opaque in its own depth-correct pass. The compositor alone fades it.
export function applyGhostOpacity(target:Material,source:Material,_value:number){if(target.transparent)target.needsUpdate=true;target.transparent=false;target.opacity=1;target.alphaTest=source.alphaTest;target.depthWrite=true;target.depthTest=true;}
