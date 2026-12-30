import {itemMatches} from './item-search.ts';
import {isCrusherGap} from './crushing-wheels.ts';
import {materialKind} from './material-kinds.ts';
import {isAir,visible,type Block,type Blueprint,type State,type Slice} from './blueprint.ts';
export interface BlockKind{id:string;name:string;blocks:Block[]}
export interface MaterialKind extends BlockKind{itemId:string;sourceIds:string[]}
// One pronunciation check per palette state, even on a blueprint with repeated blocks.
export function filterBlockNames(blocks:Block[],query:string,describe:(state:number)=>{name:string;id:string},partialPosition=false):Block[]{
  const q=query.trim().toLocaleLowerCase();
  if(!q)return [];
  const coordinates=q.match(/^\(?\s*(-?\d+)\s*[,，/\s]\s*(-?\d+)\s*[,，/\s]\s*(-?\d+)\s*\)?$/);
  if(coordinates){const pos=coordinates.slice(1).map(Number);return blocks.filter(b=>b.pos.every((v,i)=>v===pos[i]));}
  const words=q.split(/\s+/), matches=new Map<number,boolean>();
  return blocks.filter(b=>{
    let hit=matches.get(b.state);
    if(hit===undefined){
      const {name,id}=describe(b.state),text=(name+' '+id).toLocaleLowerCase();
      hit=words.every(word=>itemMatches(id,text,name,word));
      matches.set(b.state,hit);
    }
    return hit || (partialPosition && (b.pos.join(',').includes(q) || b.pos.join(' / ').includes(q)));
  });
}

export class BlockIndex{
 readonly materials:MaterialKind[];readonly kinds:BlockKind[];readonly blocks:Block[];private labels=new Map<number,{name:string;id:string}>();
 constructor(bp:Blueprint,name:(state:State)=>string,itemName?:(id:string)=>string){
  const kinds=new Map<string,BlockKind>();this.blocks=bp.blocks.filter(b=>!isAir(bp.palette[b.state])&&!isCrusherGap(bp.palette[b.state]));
  for(const b of this.blocks){const state=bp.palette[b.state];let kind=kinds.get(state.name);if(!kind){kind={id:state.name,name:name(state),blocks:[]};kinds.set(state.name,kind);}kind.blocks.push(b);if(!this.labels.has(b.state))this.labels.set(b.state,{name:name(state),id:state.name});}
  const materials=new Map<string,MaterialKind>();
  for(const kind of kinds.values()){const identity=materialKind({name:kind.id,properties:{}});if(!identity)continue;let group=materials.get(identity.id);if(!group){const translated=itemName?.(identity.itemId);group={id:identity.id,itemId:identity.itemId,name:identity.label??(translated&&translated!==identity.itemId?translated:name({name:identity.id,properties:{}})),blocks:[],sourceIds:[]};materials.set(group.id,group);}for(const b of kind.blocks)group.blocks.push(b);group.sourceIds.push(kind.id);}
  this.materials=[...materials.values()].sort((a,b)=>b.blocks.length-a.blocks.length||a.id.localeCompare(b.id));
  this.kinds=[...kinds.values()].sort((a,b)=>b.blocks.length-a.blocks.length||a.id.localeCompare(b.id));
 }
 search(query:string):Block[]{
  return filterBlockNames(this.blocks,query,state=>this.labels.get(state)!);
 }
}
// Reveal the target without changing the chosen slicing axis or unrelated hidden blocks.
export function sliceForTarget(slice:Slice,block:Block):Slice{return visible(block.pos,slice)?slice:{...slice,layer:block.pos[slice.axis]};}
