import * as THREE from 'three';
import type { Element, ModelUse } from './resources.ts';
const corners: Record<string, number[][]> = {
  south: [[0,1,1],[0,0,1],[1,1,1],[1,0,1]], north: [[1,1,0],[1,0,0],[0,1,0],[0,0,0]],
  east: [[1,1,1],[1,0,1],[1,1,0],[1,0,0]], west: [[0,1,0],[0,0,0],[0,1,1],[0,0,1]],
  up: [[0,1,0],[0,1,1],[1,1,0],[1,1,1]], down: [[0,0,1],[0,0,0],[1,0,1],[1,0,0]]
};
// Where a point of a face falls on the texture by default, and back (v up, as the geometry's UVs).
const project:Record<string,(p:THREE.Vector3)=>number[]>={
  down:p=>[p.x,p.z],up:p=>[p.x,1-p.z],north:p=>[1-p.x,p.y],south:p=>[p.x,p.y],west:p=>[p.z,p.y],east:p=>[1-p.z,p.y]
};
const unproject:Record<string,(s:number,t:number)=>number[]>={
  down:(s,t)=>[s,0,t],up:(s,t)=>[s,1,1-t],north:(s,t)=>[1-s,t,0],south:(s,t)=>[s,t,1],west:(s,t)=>[0,t,s],east:(s,t)=>[1,t,1-s]
};
const worldFace=(n:THREE.Vector3)=>Math.abs(n.y)>.9?n.y>0?'up':'down':Math.abs(n.x)>.9?n.x>0?'east':'west':n.z>0?'south':'north';
/** FaceBakery.recomputeUVs: with uvlock the texture keeps its world orientation when the blockstate turns the model. */
function lockUV(uv:number[][],direction:string,use:ModelUse){
  const turn=new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(use.y??0)).multiply(new THREE.Matrix4().makeRotationX(-THREE.MathUtils.degToRad(use.x??0)));
  const half=new THREE.Vector3(.5,.5,.5),at=(s:number,t:number)=>new THREE.Vector3(...unproject[direction](s,t) as [number,number,number]);
  const face=worldFace(at(.5,.5).sub(half).normalize().applyMatrix4(turn).normalize());
  const round=(v:number)=>Math.round(v*1e6)/1e6;
  return uv.map(([s,t])=>project[face](at(s,t).sub(half).applyMatrix4(turn).add(half)).map(round));
}
export function faceGeometry(e: Element, direction: string, use: ModelUse): THREE.BufferGeometry {
  const face = e.faces[direction], g = new THREE.BufferGeometry();
  const positions = (corners[direction] ?? corners.south).flatMap(c => c.map((v, i) => (v ? e.to[i] : e.from[i]) / 16));
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const [x,y,z] = e.from, [X,Y,Z] = e.to;
  const defaults: Record<string, number[]> = { down:[x,16-Z,X,16-z], up:[x,z,X,Z], north:[16-X,16-Y,16-x,16-y], south:[x,16-Y,X,16-y], west:[z,16-Y,Z,16-y], east:[16-Z,16-Y,16-z,16-y] };
  const [u,v,U,V] = face.uv ?? defaults[direction];
  let uv = [[u/16,1-v/16],[u/16,1-V/16],[U/16,1-v/16],[U/16,1-V/16]];
  for(let n=0;n<(face.rotation??0)/90;n++) uv=[uv[1],uv[3],uv[0],uv[2]];
  if(use.uvlock&&(use.x||use.y)&&unproject[direction])uv=lockUV(uv,direction,use);
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv.flat(),2)); g.setIndex([0,1,2,2,1,3]);
  if(e.rotation) { const r=e.rotation, axis=r.axis==='x'?0:r.axis==='y'?1:2, origin=new THREE.Vector3(...r.origin.map(v=>v/16) as [number,number,number]); g.translate(-origin.x,-origin.y,-origin.z); if(r.rescale){ const scale=[1,1,1].map((_,i)=>i===axis?1:1/Math.cos(THREE.MathUtils.degToRad(r.angle))); g.scale(...scale as [number,number,number]); } g.applyMatrix4(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(axis===0?1:0,axis===1?1:0,axis===2?1:0),THREE.MathUtils.degToRad(r.angle))); g.translate(origin.x,origin.y,origin.z); }
  return transformGeometry(g, use);
}
export function transformGeometry(g: THREE.BufferGeometry, use: ModelUse) {
  g.translate(-.5,-.5,-.5); g.rotateX(-THREE.MathUtils.degToRad(use.x??0)); g.rotateY(-THREE.MathUtils.degToRad(use.y??0)); g.translate(.5,.5,.5);
  if (use.transform) g.applyMatrix4(new THREE.Matrix4().fromArray(use.transform));
  g.computeVertexNormals(); return g;
}
