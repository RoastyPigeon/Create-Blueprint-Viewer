import {BufferAttribute,BufferGeometry,DynamicDrawUsage,Float32BufferAttribute} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
export type Disposition=0|1|2; // hidden, solid, slice ghost
export interface StaticPiece<T>{geometry:BufferGeometry;owner:T;position?:readonly number[]}
// Bound expansion across the scene. Repeated identical models keep instancing.
export class StaticBudget{
 remaining:number;
 constructor(remaining=250_000){this.remaining=remaining;}
 take<T>(pieces:StaticPiece<T>[]){const count=pieces.reduce((n,p)=>n+p.geometry.getAttribute('position').count,0);if(count>this.remaining)return false;this.remaining-=count;return true;}
}
export class StaticBatch<T>{
 solid:BufferGeometry;ghost:BufferGeometry;
 private ranges:{start:number;count:number;owner:T}[]=[];
 private owners:{end:number;owner:T}[]=[];
 private source:BufferAttribute;
 private priority?:BufferGeometry;
 private priorityOwners:{end:number;owner:T}[]=[];
 private originalColors?:Float32Array;
 private brightnessColors?:Float32BufferAttribute;
 constructor(pieces:StaticPiece<T>[]){
  const copies:BufferGeometry[]=[];let start=0;
  for(const p of pieces){const g=p.geometry.clone();if(p.position)g.translate(p.position[0],p.position[1],p.position[2]);if(!g.index)g.setIndex(Array.from({length:g.getAttribute('position').count},(_,i)=>i));const count=g.index!.count;this.ranges.push({start,count,owner:p.owner});start+=count;copies.push(g);}
  const merged=mergeGeometries(copies,false);copies.forEach(g=>g.dispose());if(!merged)throw new Error('Unable to combine compatible static geometry');
  this.solid=merged;this.source=merged.index!;
  this.ghost=new BufferGeometry();for(const [name,attribute]of Object.entries(merged.attributes))this.ghost.setAttribute(name,attribute);
  for(const g of [this.solid,this.ghost]){g.setIndex(new BufferAttribute(new Uint32Array(start),1).setUsage(DynamicDrawUsage));g.setDrawRange(0,0);g.computeBoundingBox();g.computeBoundingSphere();}
 }
 update(disposition:(owner:T)=>Disposition){
  let solid=0,ghost=0;this.owners=[];
  for(const r of this.ranges){const show=disposition(r.owner);if(!show)continue;const dest=(show===1?this.solid:this.ghost).index!,start=show===1?solid:ghost;
   (dest.array as Uint32Array).set(this.source.array.subarray(r.start,r.start+r.count),start);
   if(show===1){solid+=r.count;this.owners.push({end:solid/3,owner:r.owner});}else ghost+=r.count;
  }
  for(const [g,count]of [[this.solid,solid],[this.ghost,ghost]] as const){g.setDrawRange(0,count);g.index!.clearUpdateRanges();if(count){g.index!.addUpdateRange(0,count);g.index!.needsUpdate=true;}}
 }
 forEachOwner(visit:(owner:T)=>void){for(const r of this.ranges)visit(r.owner);}
 ownerAt(faceIndex:number){let lo=0,hi=this.owners.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.owners[mid].end<=faceIndex)lo=mid+1;else hi=mid;}return faceIndex>=0?this.owners[lo]?.owner:undefined;}
 private rest?:BufferGeometry;
 /** The solid pieces the last priorityGeometry left out: what the base draw still needs when the priority ones are repainted whole. */
 restGeometry(){
  if(!this.rest){this.rest=new BufferGeometry();this.rest.setIndex(new BufferAttribute(new Uint32Array(this.source.count),1).setUsage(DynamicDrawUsage));this.rest.boundingBox=this.solid.boundingBox;this.rest.boundingSphere=this.solid.boundingSphere;}
  for(const [name,attribute]of Object.entries(this.solid.attributes))this.rest.setAttribute(name,attribute);
  const taken=new Set(this.priorityRanges);let start=0,count=0;
  for(const range of this.owners){const end=range.end*3;if(!taken.has(range)){(this.rest.index!.array as Uint32Array).set(this.solid.index!.array.subarray(start,end),count);count+=end-start;}start=end;}
  this.rest.setDrawRange(0,count);this.rest.index!.clearUpdateRanges();if(count){this.rest.index!.addUpdateRange(0,count);this.rest.index!.needsUpdate=true;}return this.rest;
 }
 private priorityRanges:{end:number;owner:T}[]=[];
 // Select from the current solid indices, so hidden and ghost-only pieces cannot reappear.
 priorityGeometry(include:(owner:T)=>boolean){
  if(!this.priority){this.priority=new BufferGeometry();this.priority.setIndex(new BufferAttribute(new Uint32Array(this.source.count),1).setUsage(DynamicDrawUsage));this.priority.boundingBox=this.solid.boundingBox;this.priority.boundingSphere=this.solid.boundingSphere;}
  for(const [name,attribute]of Object.entries(this.solid.attributes))this.priority.setAttribute(name,attribute);
  let start=0,count=0;this.priorityOwners=[];this.priorityRanges=[];
  for(const range of this.owners){const end=range.end*3;if(include(range.owner)){this.priorityRanges.push(range);(this.priority.index!.array as Uint32Array).set(this.solid.index!.array.subarray(start,end),count);count+=end-start;this.priorityOwners.push({end:count/3,owner:range.owner});}start=end;}
  this.priority.setDrawRange(0,count);this.priority.index!.clearUpdateRanges();if(count){this.priority.index!.addUpdateRange(0,count);this.priority.index!.needsUpdate=true;}return this.priority;
 }
 priorityOwnerAt(faceIndex:number){return faceIndex>=0?this.priorityOwners.find(r=>r.end>faceIndex)?.owner:undefined;}
 setBrightness(brightness:((owner:T)=>number)|undefined){
  if(!brightness&&!this.brightnessColors)return;
  if(!this.brightnessColors){const original=this.solid.getAttribute('color'),count=this.solid.getAttribute('position').count;this.originalColors=new Float32Array(count*3).fill(1);if(original)for(let i=0;i<count;i++)this.originalColors.set([original.getX(i),original.getY(i),original.getZ(i)],i*3);this.brightnessColors=new Float32BufferAttribute(this.originalColors.slice(),3).setUsage(DynamicDrawUsage);this.solid.setAttribute('color',this.brightnessColors);this.ghost.setAttribute('color',this.brightnessColors);}
  for(const range of this.ranges){const amount=brightness?brightness(range.owner):1;for(let i=range.start;i<range.start+range.count;i++){const vertex=this.source.getX(i),j=vertex*3;this.brightnessColors.setXYZ(vertex,this.originalColors![j]*amount,this.originalColors![j+1]*amount,this.originalColors![j+2]*amount);}}
  this.brightnessColors.needsUpdate=true;
 }
 dispose(){this.priority?.dispose();this.priority=undefined;this.rest?.dispose();this.rest=undefined;this.priorityRanges=[];this.priorityOwners=[];this.solid.dispose();this.ghost.dispose();this.owners=[];this.ranges=[];}
}
