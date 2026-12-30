import {Vector3,Matrix4,Quaternion,Group,InstancedMesh,BoxGeometry,MeshBasicMaterial} from 'three';
import type {Block,Slice} from './blueprint.ts';import {visible} from './blueprint.ts';import {plain} from './nbt.ts';import {savedPosition} from './saved-position.ts';import type {Neighborhood} from './neighborhood.ts';
import {chainSpan,wheelPoint} from './chain-geometry.ts';
export const DEFAULT_PORT_RANGE=5;
export function frogReach(pos:Block['pos'],point:Vector3,range=DEFAULT_PORT_RANGE){
 const origin=new Vector3(pos[0]+.5,pos[1],pos[2]+.5);
 const distance=origin.distanceTo(point);
 const status=point.y<origin.y?'below':distance>range?'far':'valid';
 return {distance,status} as const;
}
export function frogTarget(b:Block,world?:Neighborhood):{point?:Vector3;block?:Block;note?:string;reach?:ReturnType<typeof frogReach>}{
 return resolveFrogTarget(b,pos=>world?.at(pos).name==='create:chain_conveyor'?world.blockAt(pos):undefined);
}
// A pending edit uses the same saved wheel/strand and connection checks as the renderer.
export function resolveFrogTarget<T extends Pick<Block,'nbt'>>(b:Pick<Block,'pos'|'nbt'>,wheelAt:(pos:Block['pos'])=>T|undefined):{point?:Vector3;block?:T;note?:string;reach?:ReturnType<typeof frogReach>}{
 const t=plain(b.nbt)?.Target;if(!t||!Object.keys(t).length)return {note:'未保存目标'};
 const delta=savedPosition(t.relative_pos??t.RelativePos),type=t.type??t.Type;if(!delta)return {note:'目标相对坐标未识别'};
 if(type!=='create:chain_conveyor'&&type!=='ChainConveyor')return {note:'不是已支持的锁链传动轮目标'};
 const pos=b.pos.map((n,i)=>n+delta[i]) as Block['pos'],wheel=wheelAt(pos);
 if(!wheel)return {note:'目标锁链传动轮不在蓝图内，保留目标记录'};
 const progress=t.chain_pos??t.ChainPos;if(typeof progress!=='number'||!Number.isFinite(progress))return {note:'未保存有效的链条位置'};
 const rawConnection=t.connection??t.Connection;
 const resolved=(point:Vector3)=>({block:wheel,point,reach:frogReach(b.pos,point)});
 if(rawConnection===undefined)return resolved(wheelPoint(pos,progress));
 const connection=savedPosition(rawConnection),n=plain(wheel.nbt)??{};
 if(!connection||!Array.isArray(n.Connections)||!n.Connections.some((v:any)=>savedPosition(v)?.every((x,i)=>x===connection[i])))return {note:'目标链段没有完整连接记录'};
 const endPos=pos.map((v,i)=>v+connection[i]) as Block['pos'];if(!wheelAt(endPos))return {note:'目标链段另一端不在蓝图内'};
 const {start,end}=chainSpan(pos,connection as Block['pos'],n.Speed<0),diff=end.sub(start),length=diff.length();
 if(length<1e-6)return {note:'目标链段长度无效'};
 return resolved(start.addScaledVector(diff.normalize(),Math.min(length,progress)));
}
export function frogYaw(pos:Block['pos'],point:Vector3){
 return Math.atan2(point.x-(pos[0]+.5),point.z-(pos[2]+.5))+Math.PI;
}
export function frogFrame(b:Block,world?:Neighborhood){
 const n=plain(b.nbt)??{},target=frogTarget(b,world);
 const yaw=target.point?frogYaw(b.pos,target.point):(Number.isFinite(n.PlacedYaw)?n.PlacedYaw:0)*Math.PI/180;
 return new Matrix4().makeTranslation(.5,.5,.5).multiply(new Matrix4().makeRotationY(yaw)).multiply(new Matrix4().makeTranslation(-.5,-.5,-.5));
}
// Use Create's placement colours and exact endpoints. The native renderer
// continuously emits dust particles; the viewer uses one uninterrupted line.
// The line and target share one instanced draw, without an idle animation loop.
export class FrogTargetOverlay extends Group {
 private geometry=new BoxGeometry(1,1,1);private material=new MeshBasicMaterial({color:0x9ede73,depthTest:false,depthWrite:false});private mesh=new InstancedMesh(this.geometry,this.material,2);
 constructor(){super();this.mesh.renderOrder=996;this.mesh.count=0;this.add(this.mesh);this.visible=false;}
 update(block:Block|undefined,world:Neighborhood|undefined,slice:Slice,hidden:Set<Block>){this.visible=false;this.mesh.count=0;if(!block||world?.at(block.pos).name!=='create:package_frogport'||hidden.has(block)||!visible(block.pos,slice))return;const target=frogTarget(block,world);if(!target.point||!target.block||hidden.has(target.block)||!visible(target.block.pos,slice))return;
  this.material.color.setHex(target.reach?.status==='valid'?0x9ede73:0xff7171);
  this.visible=true;const matrix=new Matrix4().makeScale(.2,.2,.2);matrix.setPosition(target.point);this.mesh.setMatrixAt(0,matrix);this.mesh.count=1;
  const start=new Vector3(block.pos[0]+.5,block.pos[1],block.pos[2]+.5),diff=target.point.clone().sub(start),length=diff.length();
  if(length>1e-6){const direction=diff.divideScalar(length),rotation=new Quaternion().setFromUnitVectors(new Vector3(0,1,0),direction);
   matrix.compose(start.clone().add(target.point).multiplyScalar(.5),rotation,new Vector3(.035,length,.035));this.mesh.setMatrixAt(this.mesh.count++,matrix);
  }
  this.mesh.instanceMatrix.needsUpdate=true;this.mesh.computeBoundingSphere();
 }
 dispose(){this.mesh.dispose();this.geometry.dispose();this.material.dispose();this.clear();}
}
