import type {BufferGeometry,BufferAttribute,InterleavedBufferAttribute} from 'three';
import type {Block} from './blueprint.ts';
type Attribute=BufferAttribute|InterleavedBufferAttribute;
function arrays(g:BufferGeometry){return [g.index,...Object.keys(g.attributes).sort().map(k=>g.attributes[k])].filter((a):a is Attribute=>!!a);}
function signature(g:BufferGeometry){let hash=2166136261;for(const a of arrays(g)){const values=a.array,bytes=new Uint8Array(values.buffer,values.byteOffset,values.byteLength);for(const value of bytes)hash=Math.imul(hash^value,16777619);}return Object.keys(g.attributes).sort().join(',')+':'+hash;}
function equal(a:BufferGeometry,b:BufferGeometry){if(!!a.index!==!!b.index)return false;const ak=Object.keys(a.attributes).sort(),bk=Object.keys(b.attributes).sort();if(ak.join(',')!==bk.join(','))return false;const aa=arrays(a),ba=arrays(b);return aa.every((v,i)=>{const w=ba[i];return v.itemSize===w.itemSize&&v.normalized===w.normalized&&v.array.constructor===w.array.constructor&&v.array.length===w.array.length&&v.array.every((n,j)=>Object.is(n,w.array[j]));});}
export interface GeometryBatch<T>{geometry:BufferGeometry;material:T;all:Block[];hideAgainst?:number[]}
// Exact geometry equality after hashing: never merge merely similar positions,
// texture coordinates or neighbour-visibility rules. Retain original Block objects.
export class GeometryBatches<T>{
 entries:GeometryBatch<T>[]=[];private buckets=new Map<string,GeometryBatch<T>[]>();
 add(geometry:BufferGeometry,material:T,materialKey:string,blocks:Block[],hideAgainst?:number[]){
  const key=materialKey+':'+(hideAgainst?.join(',')??'')+':'+signature(geometry),bucket=this.buckets.get(key)??[],existing=bucket.find(e=>equal(e.geometry,geometry));
  if(existing){existing.all.push(...blocks);return {entry:existing,reused:true};}
  const entry={geometry,material,all:[...blocks],hideAgainst};bucket.push(entry);this.buckets.set(key,bucket);this.entries.push(entry);return {entry,reused:false};
 }
}
