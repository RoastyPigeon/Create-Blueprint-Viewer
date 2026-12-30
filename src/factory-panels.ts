import {Box3,Matrix4,Vector3} from 'three';
import type {State,Block} from './blueprint.ts';
import {plain} from './nbt.ts';
export const panelSlots=['top_left','top_right','bottom_left','bottom_right'] as const;
const offsets=[[1,1],[0,1],[1,0],[0,0]];
/** FactoryPanelModel.addPanel: slot offset, centered Y180, X(face+90), then facing yaw. */
export function panelFrame(s:State,slot:string){
 const face=s.properties.face??'floor',yaw=({south:0,west:-90,north:180,east:90}[s.properties.facing??'south']??0)+(face==='ceiling'?180:0),pitch=face==='floor'?0:face==='ceiling'?180:90;
 const rotation=new Matrix4().makeRotationY(yaw*Math.PI/180).multiply(new Matrix4().makeRotationX(pitch*Math.PI/180)).multiply(new Matrix4().makeRotationY(Math.PI));
 const [x,z]=offsets[panelSlots.indexOf(slot as typeof panelSlots[number])]??[0,0];
 return new Matrix4().makeTranslation(.5,.5,.5).multiply(rotation).multiply(new Matrix4().makeTranslation(-.5,-.5,-.5)).multiply(new Matrix4().makeTranslation(x*.5,0,z*.5));
}
export function panelCenter(s:State,slot:string){return new Vector3(.25,1.5/16,.25).applyMatrix4(panelFrame(s,slot));}
/** FactoryPanelSlotPositioning + ValueBoxTransform's default half scale. */
export function panelItemFrame(s:State,slot:string){
 const p=panelCenter(s,slot),face=s.properties.face??'floor',yaw=({south:0,west:-90,north:180,east:90}[s.properties.facing??'south']??0)+(face==='ceiling'?180:0),pitch=face==='floor'?90:face==='ceiling'?-90:0;
 return new Matrix4().makeTranslation(p.x,p.y,p.z).multiply(new Matrix4().makeRotationY((yaw+180)*Math.PI/180)).multiply(new Matrix4().makeRotationX(pitch*Math.PI/180)).multiply(new Matrix4().makeScale(.5,.5,.5));
}
export function activePanelSlots(b:Block){const n=plain(b.nbt)??{};return panelSlots.filter(slot=>n[slot]&&typeof n[slot]==='object'&&Object.keys(n[slot]).length>0);}
export function panelBounds(s:State,b:Block,slot:string){return new Box3(new Vector3(0,-.005,0),new Vector3(.5,.17,.5)).applyMatrix4(panelFrame(s,slot)).translate(new Vector3(...b.pos));}
export function pickedPanelSlot(s:State,b:Block,point:Vector3){
 if(s.name!=='create:factory_gauge')return;
 let closest:string|undefined,best=Infinity;const local=point.clone().sub(new Vector3(...b.pos));
 for(const slot of activePanelSlots(b)){const distance=panelCenter(s,slot).distanceToSquared(local);if(distance<best){best=distance;closest=slot;}}
 return best<.5*.5?closest:undefined;
}
