import {isCrusherGap} from './crushing-wheels.ts';
import {Box3,Ray,Vector3} from 'three';
import type {Block,Blueprint} from './blueprint.ts';
import {thinShaft} from './kinetic-paths.ts';

// Positive reference impacts shared by the two supported Create profiles (6.0.8 and 6.0.10).
// A load may also pass rotation to other machines. Impact never changes its ports.
const impacts=new Map<string,number>();
for(const [value,ids] of [
  [1,['chain_conveyor','cuckoo_clock','mysterious_cuckoo_clock']],
  [2,['encased_fan','mechanical_arm','mechanical_crafter','weighted_ejector']],
  [4,['clockwork_bearing','copper_backtank','deployer','elevator_pulley','hose_pulley','mechanical_bearing',
    'mechanical_drill','mechanical_mixer','mechanical_piston','mechanical_pump','mechanical_saw','millstone',
    'netherite_backtank','rope_pulley','sticky_mechanical_piston','turntable']],
  [8,['crushing_wheel','mechanical_press']]
] as const)for(const id of ids)impacts.set('create:'+id,value);
export const referenceImpact=(id:string)=>impacts.get(id);
export const impactLabel=(value:number)=>'参考应力消耗 '+value+' SU/RPM';
export const markerSize=.2;

export interface KineticTarget {block:Block;bounds:Box3;impact?:number}
function positionKey(x:number,y:number,z:number){return (x*4096+y)*4096+z;}

// Walk the blueprint grid from the camera towards the back. Empty cells and ordinary
// blocks cost one step; only displayed transmission bodies can intercept the ray.
export class KineticTargets{
  private cells=new Map<number,KineticTarget>();
  private bounds=new Box3();
  clear(){this.cells.clear();this.bounds.makeEmpty();}
  add(bp:Blueprint,block:Block){
    const state=bp.palette[block.state],shaft=thinShaft(state);
    const center=new Vector3(...block.pos).addScalar(.5),size=new Vector3(1,1,1);
    if(shaft)size.setScalar(2*shaft.radius).setComponent(shaft.dim,1);
    const item={block,bounds:new Box3().setFromCenterAndSize(center,size),impact:referenceImpact(state.name)};
    // The gap between crushing wheels is invisible: the ray goes on to what is behind it.
    if(!isCrusherGap(state)){this.cells.set(positionKey(...block.pos),item);this.bounds.union(item.bounds);}
    return item;
  }
  pick(ray:Ray,accept?:(block:Block)=>boolean){
    if(!this.cells.size)return;
    const entry=new Vector3();
    if(this.bounds.containsPoint(ray.origin))entry.copy(ray.origin);
    else if(!ray.intersectBox(this.bounds,entry))return;
    entry.addScaledVector(ray.direction,1e-7);
    const cell=entry.clone().floor(),d=ray.direction,step=d.toArray().map(Math.sign);
    const delta=d.toArray().map(n=>n===0?Infinity:Math.abs(1/n));
    const next=delta.map((stride,i)=>step[i]===0?Infinity:
      Math.abs(cell.getComponent(i)+(step[i]>0?1:0)-entry.getComponent(i))*stride);
    const min=this.bounds.min,max=this.bounds.max,point=new Vector3();
    while(cell.x>=Math.floor(min.x)&&cell.x<max.x&&cell.y>=Math.floor(min.y)&&cell.y<max.y&&cell.z>=Math.floor(min.z)&&cell.z<max.z){
      const item=this.cells.get(positionKey(cell.x,cell.y,cell.z));
      if(item&&(!accept||accept(item.block))&&ray.intersectBox(item.bounds,point)){
        let onMarker=false;
        if(item.impact){
          const center=item.bounds.getCenter(new Vector3());
          onMarker=ray.intersectsBox(new Box3().setFromCenterAndSize(center,new Vector3().setScalar(markerSize)));
        }
        return {block:item.block,point,impact:item.impact,onMarker};
      }
      const t=Math.min(...next);
      for(let axis=0;axis<3;axis++)if(next[axis]<=t+1e-9){
        cell.setComponent(axis,cell.getComponent(axis)+step[axis]);next[axis]+=delta[axis];
      }
    }
  }
}
