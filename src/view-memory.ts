import type {Slice} from './blueprint.ts';
import type {PerspectiveCamera,Vector3} from 'three';
type Vec=[number,number,number];
export interface ViewState{position:Vec;target:Vec;up:Vec;zoom:number;slice:Slice;ghost:boolean;opacity:number}
interface Controls{target:Vector3;update:()=>unknown}
const vec=(v:any):v is Vec=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1e7);
export function validView(v:any):v is ViewState{return !!v&&vec(v.position)&&vec(v.target)&&vec(v.up)&&Math.hypot(...v.up)>.01&&Math.hypot(...v.position.map((n:number,i:number)=>n-v.target[i]))>.01&&Number.isFinite(v.zoom)&&v.zoom>=.01&&v.zoom<=100&&[0,1,2].includes(v.slice?.axis)&&['all','below','above','single'].includes(v.slice?.mode)&&Number.isInteger(v.slice?.layer)&&v.slice.layer>=0&&v.slice.layer<=4096&&typeof v.ghost==='boolean'&&Number.isFinite(v.opacity)&&v.opacity>=0&&v.opacity<=1;}
export function captureView(camera:PerspectiveCamera,controls:Controls,slice:Slice,ghost:boolean,opacity:number):ViewState{return {position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray(),zoom:camera.zoom,slice:{...slice},ghost,opacity};}
export function restoreCamera(state:ViewState,camera:PerspectiveCamera,controls:Controls){camera.position.fromArray(state.position);camera.up.fromArray(state.up).normalize();camera.zoom=state.zoom;controls.target.fromArray(state.target);camera.far=Math.max(1000,camera.position.distanceTo(controls.target)*10);camera.updateProjectionMatrix();controls.update();}
export function clampView(state:ViewState,size:readonly number[]):ViewState{return {...state,slice:{...state.slice,layer:Math.min(state.slice.layer,Math.max(0,size[state.slice.axis]-1))}};}
export { fingerprint as blueprintViewKey } from './session/fingerprint.ts';
const STORAGE_KEY='create-viewer:view-memory:v1',LIMIT=30;
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
export class ViewMemory{
 private entries=new Map<string,ViewState>();persistent=true;
 private storage:()=>StorageLike;
 constructor(storage:()=>StorageLike){this.storage=storage;try{const raw=this.storage().getItem(STORAGE_KEY);if(raw){const data=JSON.parse(raw);if(Array.isArray(data))for(const entry of data.slice(-LIMIT))if(Array.isArray(entry)&&typeof entry[0]==='string'&&entry[0].length<=80&&validView(entry[1]))this.entries.set(entry[0],entry[1]);}}catch{this.persistent=false;}}
 get(key:string){const value=this.entries.get(key);return value?structuredClone(value):undefined;}
 set(key:string,state:ViewState){if(!validView(state))return;this.entries.delete(key);this.entries.set(key,structuredClone(state));while(this.entries.size>LIMIT)this.entries.delete(this.entries.keys().next().value!);this.write();}
 remove(key:string){this.entries.delete(key);this.write();}
 private write(){try{this.storage().setItem(STORAGE_KEY,JSON.stringify([...this.entries]));this.persistent=true;}catch{this.persistent=false;}}
}
