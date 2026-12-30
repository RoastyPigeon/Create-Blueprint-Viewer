import {Float32BufferAttribute,Matrix4,Vector3,type BufferGeometry,type InstancedMesh} from 'three';
import type {Segment} from './kinetic-paths.ts';

// Shared shapes for overlay marks, so every view draws lines, arrows and small markers the same way.
// Lines and arrows are Segment lists: hand them to writeStrokes (outline-layer.ts) with a width and colour.

const UP=new Vector3(0,1,0),X=new Vector3(1,0,0);
const seg=(a:Vector3,b:Vector3):Segment=>[a.toArray() as Segment[0],b.toArray() as Segment[1]];

/** A straight line from a to b. */
export const line=(a:Vector3,b:Vector3):Segment[]=>[seg(a,b)];

/** Dashes along a→b: `perBlock` dashes per block length, clamped to [min,max]; each dash fills half its slot. */
export function dashed(a:Vector3,b:Vector3,perBlock=2,min=2,max=12):Segment[]{
  const n=Math.min(max,Math.max(min,Math.ceil(a.distanceTo(b)*perBlock))),out:Segment[]=[];
  for(let i=0;i<n;i++)out.push(seg(a.clone().lerp(b,i/n),a.clone().lerp(b,(i+.5)/n)));
  return out;
}

export interface ArrowStyle {
  /** Where the tip sits along a→b (0..1). */ at?:number;
  /** Head length in blocks. */ length?:number;
  /** Half the head width in blocks. */ halfWidth?:number;
  /** 2 adds a second pair of barbs at right angles, so the arrow reads from any side. */ planes?:1|2;
}
/** Arrow head pointing from a towards b. */
export function arrowHead(a:Vector3,b:Vector3,{at=.65,length=.2,halfWidth=.1,planes=1}:ArrowStyle={}):Segment[]{
  const axis=b.clone().sub(a);if(axis.lengthSq()<1e-12)return [];axis.normalize();
  const tip=a.clone().lerp(b,at),base=tip.clone().addScaledVector(axis,-length);
  const side=new Vector3().crossVectors(axis,Math.abs(axis.y)<.9?UP:X).normalize();
  const normals=planes===2?[side,new Vector3().crossVectors(axis,side)]:[side];
  return normals.flatMap(n=>[-1,1].map(sign=>seg(tip,base.clone().addScaledVector(n,halfWidth*sign))));
}

/** Three short axis lines through a point: marks an empty target cell. */
export function cross(center:Vector3,radius=.18):Segment[]{
  return [new Vector3(radius,0,0),new Vector3(0,radius,0),new Vector3(0,0,radius)].map(d=>seg(center.clone().sub(d),center.clone().add(d)));
}

/** Light a marker geometry by its normals (top brightest) so a flat colour still reads as a solid. */
export function shadeByNormal<T extends BufferGeometry>(geometry:T):T{
  const normals=geometry.getAttribute('normal'),colors:number[]=[];
  for(let i=0;i<normals.count;i++){const shade=.78+.19*normals.getY(i)+.08*normals.getX(i)+.03*normals.getZ(i);colors.push(shade,shade,shade);}
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
  return geometry;
}

/** Small solid markers (gold cubes, source diamonds…) at block centres or given points. */
export function placeMarkers(mesh:InstancedMesh,centers:readonly (readonly number[])[],scale:readonly [number,number,number]){
  const matrix=new Matrix4().makeScale(...scale),p=new Vector3();
  centers.forEach((c,i)=>mesh.setMatrixAt(i,matrix.setPosition(p.set(c[0],c[1],c[2]))));
  mesh.count=centers.length;mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
}
/** Centre of a block position. */
export const blockCenter=(pos:readonly number[]):[number,number,number]=>[pos[0]+.5,pos[1]+.5,pos[2]+.5];
