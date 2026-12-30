import type {Block,Blueprint,State} from './blueprint.ts';
import {plain} from './nbt.ts';

export const NETWORK_COLORS=[0x90adcd,0xf2ab68,0x82d69e,0xda8bd2,0x75d6d1,0xe8d56c,0xc5a0f5,0xf48d99,0xa8c85e,0x71b5f5,0xf8c7a0,0x9ce8bf,0xeaabe5,0x84c4b3,0xd5b57a,0xb7bfd4];
export interface StorageNetwork {id:string;index:number;color:number;blocks:Block[]}
export function networkUUID(value:unknown):string|undefined{
 if(typeof value==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value))return value.toLowerCase();
 if(!(value instanceof Int32Array)&&!Array.isArray(value))return;
 const a=Array.from(value);if(a.length!==4||!a.every(v=>Number.isInteger(v)&&v>=-2147483648&&v<=4294967295))return;
 const hex=a.map(v=>(v>>>0).toString(16).padStart(8,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export function savedNetworkIds(state:State,block:Block):string[]{
 const n=plain(block.nbt)??{},ids:string[]=[];
 // Only official logistics members; redstone-link frequencies are a different system.
 if(['create:stock_link','create:stock_ticker','create:redstone_requester'].includes(state.name)){const id=networkUUID(n.Freq);if(id)ids.push(id);}
 if(state.name==='create:factory_gauge')for(const slot of ['top_left','top_right','bottom_left','bottom_right']){const id=networkUUID(n[slot]?.Freq);if(id)ids.push(id);}
 return [...new Set(ids)];
}
export function storageNetworks(bp:Blueprint):StorageNetwork[]{
 const groups=new Map<string,Block[]>();for(const b of bp.blocks)for(const id of savedNetworkIds(bp.palette[b.state],b)){const list=groups.get(id)??[];list.push(b);groups.set(id,list);}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([id,blocks],index)=>({id,index,color:NETWORK_COLORS[index]??0xaaaaaa,blocks}));
}
export function networksForSelection(networks:StorageNetwork[],selected?:Block,slot?:string){if(selected&&slot){const id=networkUUID(plain(selected.nbt)?.[slot]?.Freq);return networks.filter(n=>n.index<16&&n.id===id);}const members=selected?networks.filter(n=>n.blocks.includes(selected)):[];return (members.length?members:networks).filter(n=>n.index<16);}
