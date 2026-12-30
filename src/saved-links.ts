import {targetReader} from './machine-targets.ts';
import {isAir,type Block,type Blueprint,type Slice,visible} from './blueprint.ts';
import {plain} from './nbt.ts';
import {knownPosition,savedPosition} from './saved-position.ts';
import {directions,opposite,Neighborhood} from './neighborhood.ts';
export type LinkCategory='machine'|'display'|'factory'|'postal';
export type LinkMode='machine'|'none'|'storage'|'display'|'factory'|'all'|'postal'|'postal_send'|'postal_receive';
export interface LinkEnd{block?:Block;pos?:Block['pos'];saved?:Block['pos'];slot?:string;status:'air'|'ok'|'outside'|'missing'|'unknown'|'invalid'|'unset'}
export interface SavedLink{category:LinkCategory;kind:string;label:string;from:LinkEnd;to:LinkEnd;owners:Block[];directed:boolean;pointType?:string;amount?:number;pathMode?:number;sourceSlot?:string;postalHandoff?:boolean}
const slots=['top_left','top_right','bottom_left','bottom_right'];
export const slotName=(slot?:string)=>slot?({top_left:'左上',top_right:'右上',bottom_left:'左下',bottom_right:'右下'} as Record<string,string>)[slot]??slot:'';
function panel(value:any){const v=value?.position??value,p=savedPosition(v?.pos??v),slot=typeof v?.slot==='string'?v.slot:Number.isInteger(v?.Slot)?slots[v.Slot]:undefined;return p&&slots.includes(slot)?{pos:p as Block['pos'],slot}:undefined;}
export function readSavedLinks(bp:Blueprint,world=new Neighborhood(bp)){
 const at=(pos:number[])=>{const b=world.blockAt(pos);return b&&!isAir(bp.palette[b.state])?b:undefined;};
 const data=new Map<Block,any>(),links:SavedLink[]=[],warnings:string[]=[],dedup=new Map<string,SavedLink>();
 // Explicit saved world positions are anchors, not a guess based on nearby blocks.
 const origins=new Map<string,Block['pos']>();for(const b of bp.blocks){if(!b.nbt)continue;const n=plain(b.nbt)??{};data.set(b,n);const known=knownPosition(n);if(known){const delta=known.map((v,i)=>v-b.pos[i]) as Block['pos'];origins.set(delta.join(','),delta);}}
 const origin=origins.size===1?[...origins.values()][0]:undefined;
 function local(pos:Block['pos'],slot?:string,expectedPanel=false):LinkEnd{const block=at(pos),outside=pos.some((v,i)=>v<0||v>=bp.size[i]),valid=block&&(!expectedPanel||bp.palette[block.state].name==='create:factory_gauge'&&!!data.get(block)?.[slot!]);return {pos,slot,block:valid?block:undefined,status:outside?'outside':valid?'ok':'missing'};}
 const own=(b:Block,slot?:string):LinkEnd=>({block:b,pos:b.pos,slot,status:'ok'});
 function absolute(value:any,owner:Block,expectedPanel=true):LinkEnd{
  const entry=panel(value);if(!entry)return {status:'invalid'};
  const n=data.get(owner)??{},known=knownPosition(n),shift=known?known.map((v,i)=>v-owner.pos[i]):origin;
  if(shift)return {...local(entry.pos.map((v,i)=>v-shift[i]) as Block['pos'],entry.slot,expectedPanel),saved:entry.pos};
  // A pair of reciprocal local panel records can establish local coordinates without an origin.
  const candidate=at(entry.pos),candidateData=candidate&&data.get(candidate),ownerPos=owner.pos.join(',');
  const reciprocal=candidateData&&[...slots.flatMap(s=>[...entries(candidateData[s]?.Targeting),...entries(candidateData[s]?.TargetedBy),...entries(candidateData[s]?.TargetedByLinks)]),...entries(candidateData.LinkedGauges)].some(v=>panel(v)?.pos.join(',')===ownerPos);
  if(reciprocal)return {...local(entry.pos,entry.slot,expectedPanel),saved:entry.pos};
  return {saved:entry.pos,slot:entry.slot,status:'unknown'};
 }
 function add(link:SavedLink){
  const endpointKey=(e:LinkEnd)=>JSON.stringify([e.pos??e.saved??e.status,e.slot??'']);
  const pair=[endpointKey(link.from),endpointKey(link.to)];
  if(link.kind==='chain')pair.sort();
  const key=JSON.stringify([link.category,link.kind,link.pointType,...pair]),previous=dedup.get(key);
  if(previous){
   previous.owners=[...new Set([...previous.owners,...link.owners])];
   if(link.amount!==undefined)previous.amount=link.amount;
   if(link.pathMode!==undefined)previous.pathMode=link.pathMode;
   if(link.sourceSlot!==undefined)previous.sourceSlot=link.sourceSlot;
   return;
  }
  if(links.length>=4096){if(!warnings.length)warnings.push('连接记录过多，仅显示前 4096 条。');return;}
  dedup.set(key,link);links.push(link);
 }
 function relative(owner:Block,offset:number[]|undefined):LinkEnd{
  return offset?local(owner.pos.map((v,i)=>v+offset[i]) as Block['pos']):{status:'invalid'};
 }
 function entries(v:any):any[]{return Array.isArray(v)?v.slice(0,256):[];}
 for(const b of bp.blocks){const n=data.get(b)??{},state=bp.palette[b.state];
  const reader=targetReader(state,n);
  if(reader)for(const target of reader(state,n)){
   let end=relative(b,target.offset);
   if(target.kind==='launch'&&end.status==='missing')end={...end,status:'air'};
   if(target.kind==='chain'&&end.block&&bp.palette[end.block.state].name!=='create:chain_conveyor')end={...end,block:undefined,status:'missing'};
   const incoming=target.kind==='take';
   add({category:'machine',kind:target.kind,label:target.label,pointType:target.pointType,from:incoming?end:own(b),to:incoming?own(b):end,
    owners:[b],directed:target.kind!=='chain'&&target.kind!=='unknown-arm'});
  }
  if(state.name==='create:display_link'){
   const linked=entries(n.LinkedGauges),dir=directions[opposite[state.properties.facing]],source=linked.length?absolute(linked[0],b):dir?local(b.pos.map((v,i)=>v+dir[i]) as Block['pos']):{status:'invalid' as const};
   add({category:'display',kind:'display-source',label:'信息来源',from:source,to:own(b),owners:[b],directed:true});
   const delta=savedPosition(n.TargetOffset),target=delta&&delta.some(v=>v!==0)?relative(b,delta):{status:delta?'unset' as const:'invalid' as const};
   add({category:'display',kind:'display-target',label:'显示目标'+(Number.isInteger(n.TargetLine)?' · 第 '+(n.TargetLine+1)+' 行':''),from:own(b),to:target,owners:[b],directed:true});
  }
  if(state.name==='create:factory_gauge')for(const slot of slots){const saved=n[slot];if(!saved)continue;
   for(const value of entries(saved.Targeting))add({category:'factory',kind:'panel',label:'仪表关联',from:own(b,slot),to:absolute(value,b),owners:[b],directed:true});
   for(const value of entries(saved.TargetedBy))add({category:'factory',kind:'panel',label:'仪表关联',from:absolute(value,b),to:own(b,slot),owners:[b],amount:Number.isFinite(value.amount??value.Amount)?value.amount??value.Amount:undefined,pathMode:value.arrow_bending??value.ArrowBending,directed:true});
   for(const value of entries(saved.TargetedByLinks))add({category:'factory',kind:'support',label:'仪表外部连接',from:{...absolute(value,b,false),slot:undefined},to:own(b,slot),owners:[b],pathMode:value.arrow_bending??value.ArrowBending,sourceSlot:panel(value)?.slot,directed:false});
  }
  for(const value of entries(n.LinkedGauges))add({category:'factory',kind:'support',label:'仪表外部连接',from:own(b),to:absolute(value,b),owners:[b],directed:false});
 }
 return {links,warnings};
}
export function linkTouches(l:SavedLink,block:Block,slot?:string){return slot?l.from.block===block&&l.from.slot===slot||l.to.block===block&&l.to.slot===slot:l.from.block===block||l.to.block===block||l.owners.includes(block);}
export function linksForSelection(links:SavedLink[],selected:Block|undefined,mode:LinkMode,slot?:string){if(mode.startsWith('postal'))return selected?links.filter(l=>l.category==='postal'&&(mode!=='postal_receive'&&l.from.block===selected&&(!slot||l.from.slot===slot)||mode!=='postal_send'&&(!l.postalHandoff||mode==='postal')&&l.to.block===selected&&(!slot||l.to.slot===slot))):[];const filtered=links.filter(l=>mode==='all'&&l.category!=='postal'||mode===l.category);const related=selected?filtered.filter(l=>linkTouches(l,selected,slot)):[];return slot||related.length?related:filtered;}
export function linkBlocks(links:SavedLink[]){return new Set(links.flatMap(l=>[...l.owners,...l.from.block?[l.from.block]:[],...l.to.block?[l.to.block]:[]]));}
export function drawableLink(link:SavedLink,slice:Slice,hidden:Set<Block>){return [link.from,link.to].every(e=>!!e.pos&&visible(e.pos,slice)&&(e.block?!hidden.has(e.block):e.status==='air'));}
