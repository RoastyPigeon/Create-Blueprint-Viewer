import {Matrix4,Vector3} from 'three';
import type {State} from './blueprint.ts';
import {axisOf,directions,opposite,sides as faceOrder} from './neighborhood.ts';
import {crossShaftAxis} from './shaft-parts.ts';
import type {Surface} from './model-parts.ts';
import type {Block} from './blueprint.ts';
import {Neighborhood,offset} from './neighborhood.ts';
import type {Resources} from './resources.ts';

export const hasSideFilters=(s:State)=>s.name==='create:brass_tunnel'||s.name==='create_connected:inventory_bridge';
export function sidedFilters(n:Record<string,any>):{side:string;data:Record<string,any>}[]{
 if(!Array.isArray(n.Filters))return [];
 return n.Filters.flatMap((data:any)=>data&&Number.isInteger(data.Side)&&faceOrder[data.Side]&&data.Filter?
  [{side:faceOrder[data.Side],data}]:[]);
}
const yaw:Record<string,number>={south:0,east:90,west:-90,north:180};
const horizontal=Object.keys(yaw);
const rad=Math.PI/180;
const marked=/^(?:filter[_-]?slot|filter[_-]?panel|filter[_-]?socket)(?:[_-](?:face|front|top))?$/i;
export function isFilterFace(ref:string,path:string){
 return marked.test(ref.slice(1))||marked.test(path.slice(path.lastIndexOf('/')+1,-4));
}
// Use the transformed quad: variants, multipart models and element rotations
// have already been applied. Avoid projecting an icon onto a machine's casing.
export function markedFilterFrames(parts:Surface[],side?:string){
 const result:Matrix4[]=[];
 for(const part of parts){
  if(!part.filterFace)continue;
  const positions=part.geometry.getAttribute('position');if(positions.count!==4)continue;
  const points=Array.from({length:4},(_,i)=>new Vector3().fromBufferAttribute(positions,i));
  const normal=new Vector3().fromBufferAttribute(part.geometry.getAttribute('normal'),0).normalize();
  if(side&&normal.dot(new Vector3(...directions[side]))<.7)continue;
  const span=Math.min(points[0].distanceTo(points[1]),points[0].distanceTo(points[2]));
  if(span<.09||span>.76)continue;
  const center=points.reduce((sum,p)=>sum.add(p),new Vector3()).multiplyScalar(.25).addScaledVector(normal,.012);
  const z=normal.negate(),up=Math.abs(z.y)>.95?new Vector3(0,0,-1):new Vector3(0,1,0);
  const x=up.cross(z).normalize(),y=z.clone().cross(x);
  result.push(new Matrix4().makeBasis(x,y,z).setPosition(center).scale(new Vector3().setScalar(Math.min(.65,span*1.6))));
 }
 return result;
}
export const isShopCloth=(s:State)=>s.name.startsWith('create:')&&s.name.endsWith('_table_cloth');
export function shopFilterFrame(b:Block,facing:number,world:Neighborhood|undefined,res:Resources){
 const side=['south','west','north','east'][facing];if(!side||!world)return [];
 const front=offset(b.pos,directions[side]),below=world.at(offset(front,directions.down));
 let covered=isShopCloth(world.at(front));
 if(!covered){
  // For standard model cubes the full support face agrees with the native
  // occlusion shape. Non-cubic supports can have a custom Java collision shape.
  try{covered=res.uses(below).some(use=>res.model(use.model).elements?.some(e=>!e.rotation&&e.from.every(v=>v===0)&&e.to.every(v=>v===16)));}catch{/* air or unavailable support */}
 }
 const a=yaw[side];return [covered?frame(8,.75,15.25,180+a,90,.5,a):frame(12,-2.75,16.75,180+a,0,.5,a)];
}
function frame(x:number,y:number,z:number,turn:number,tilt:number,scale=.5,offsetTurn=0){
 const p=new Vector3(x/16-.5,y/16-.5,z/16-.5).applyAxisAngle(new Vector3(0,1,0),offsetTurn*rad).addScalar(.5);
 return new Matrix4().makeTranslation(p.x,p.y,p.z).multiply(new Matrix4().makeRotationY(turn*rad))
  .multiply(new Matrix4().makeRotationX(tilt*rad)).multiply(new Matrix4().makeScale(scale,scale,scale));
}
function face(side:string,radius:number,height=8,shift=[0,0,0],roll=0){
 const d=directions[side],vertical=d[1],y=vertical?8+vertical*radius:height;
 const m=frame(8+d[0]*radius+shift[0],y+shift[1],8+d[2]*radius+shift[2],(yaw[side]??0)+180,vertical*90);
 return roll?m.multiply(new Matrix4().makeRotationZ(roll*rad)):m;
}
// Unmarked custom models still get an explicitly labelled preview annotation.
// Use the block boundary so the marker does not claim to locate a native slot.
export function filterMarkerFrame(side='up'){return face(side,9);}
// Origins are in model pixels, using the target versions' ValueBoxTransform classes.
export function machineFilterFrames(s:State,side?:string):Matrix4[]{
 const p=s.properties,f=p.facing??'north',a=yaw[f]??0;
 switch(s.name){
 case 'create:basin':return horizontal.map(dir=>face(dir,8.05,12));
 case 'create:mechanical_saw':{
  if(f!=='up')return [];
  const first=p.axis_along_first==='true',flipped=p.flipped==='true',delta=flipped?-3:3;
  return [frame(first?8+delta:8,12.5,first?8:8+delta,(first?90:0)+(flipped?0:180),90)];
 }
 case 'create:deployer':{
  const shaft=crossShaftAxis(f,p.axis_along_first==='true'),shift=directions[f].map(v=>-2*v);
  return faceOrder.filter(dir=>axisOf(dir)!==axisOf(f)&&axisOf(dir)!==shaft).map(dir=>{
   const m=face(dir,7.5,8,shift);
   if(axisOf(dir)==='y')m.multiply(new Matrix4().makeRotationZ((dir==='up'?-1:1)*(180+a)*rad));
   return m;
  });
 }
 case 'create:content_observer':case 'create:stockpile_switch':case 'create:threshold_switch':{
  const target=p.target==='ceiling'?'up':p.target==='floor'?'down':f,threshold=s.name!=='create:content_observer';
  const sides=faceOrder.filter(dir=>{
   if(dir===target)return false;
   if(dir===opposite[target])return true;
   if(axisOf(target)!=='y')return dir==='up'||dir==='down'&&threshold;
   return threshold?axisOf(dir)!==axisOf(f):dir===(target==='up'?opposite[f]:f);
  });
  return sides.map(dir=>face(dir,7.5,8,[0,0,0],dir==='up'?180-a:0));
 }
 case 'create:smart_fluid_pipe':{
  const wall=p.face==='wall',ceiling=p.face==='ceiling',angle=a+(wall?180:0);
  const y=ceiling?0.55:wall?11.4:15.45,z=ceiling?4.6:wall?0.55:4.625;
  return [frame(8,y,z,angle,ceiling?-45:45,.51,angle)];
 }
 case 'create:item_hatch':return [frame(8,5.15,9.5,a,-45,.5*.965,a)];
 case 'create:brass_tunnel':return side&&horizontal.includes(side)?[face(side,7.5,13)]:[];
 case 'create_connected:inventory_bridge':{
  if(!side||axisOf(side)!==p.axis)return [];
  if(axisOf(side)!=='y')return [face(side,7.5,15.5)];
  return [face(side,7.5,8,[0,0,7.5],side==='up'?180:0)];
 }
 case 'create:contraption_controls':return [frame(8,14,5.5,a+180,67.5,.508,a)];
 case 'create:mechanical_roller':return [frame(11,15.5,11,a+180,90,.5,a+180)];
 case 'create:creative_crate':return [frame(8,13.5,8,0,90)];
 case 'create:track_observer':return [frame(8,15.5,8,0,90)];
 default:return [];
 }
}
