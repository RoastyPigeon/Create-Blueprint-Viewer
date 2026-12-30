import {isFilteredPassage,isUnfilteredFunnel} from './block-families.ts';
import {BoxGeometry,Matrix4,PlaneGeometry,Vector3} from 'three';
import type {Block,State} from './blueprint.ts';
import {plain,type Tag} from './nbt.ts';
import type {Resources} from './resources.ts';
import type {Surface} from './model-surfaces.ts';
import {itemIconSurfaces} from './recipe-boards.ts';
import {machineFilterFrames,sidedFilters,hasSideFilters,markedFilterFrames,isShopCloth,shopFilterFrame,filterMarkerFrame} from './machine-filter-slots.ts';
import type {Neighborhood} from './neighborhood.ts';

const yaw:Record<string,number>={south:0,west:-90,north:180,east:90};
const T=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z);
const RY=(a:number)=>new Matrix4().makeRotationY(a*Math.PI/180),RX=(a:number)=>new Matrix4().makeRotationX(a*Math.PI/180);
const quantitySlot=(s:State)=>isFilteredPassage(s.name);
function itemId(f:any){return typeof f?.id==='string'&&f.id!=='minecraft:air'&&(f.count??f.Count??1)>0?f.id:undefined;}
function entries(s:State,b:Block){
 if(!b.nbt)return [];
 if(b.nbt.type!==10)return [];
 const tags=b.nbt.value as Record<string,Tag>;
 if(tags.Filters||hasSideFilters(s)){
  const sides=sidedFilters({Filters:plain(tags.Filters)});
  if(sides.length||hasSideFilters(s))return sides;
 }
 if(!tags.Filter&&!(quantitySlot(s)&&tags.FilterAmount))return [];
 const n:Record<string,any>={};
 for(const key of ['Filter','FilterAmount','UpTo','Facing'] as const)if(key in tags)n[key]=plain(tags[key]);
 return n.Filter||quantitySlot(s)?[{side:undefined,data:n}]:[];
}
export function filterDisplayKey(s:State,b:Block){
 const keys=entries(s,b).filter(e=>itemId(e.data.Filter)||quantitySlot(s)).map(({side,data:n})=>
  [side,itemId(n.Filter),quantitySlot(s)?[n.FilterAmount,n.UpTo,n.Filter?.components?.['minecraft:max_stack_size']]:null]);
 return keys.length?JSON.stringify(isShopCloth(s)?[keys,b.pos]:keys):'';
}

/** Official FunnelFilterSlotPositioning / SmartChuteFilterSlotPositioning frames. */
export function filterSlotFrames(s:State,side?:string):Matrix4[]{
 if(!quantitySlot(s))return machineFilterFrames(s,side);
 const chute=s.name==='create:smart_chute',belt=s.name==='create:brass_belt_funnel',f=s.properties.facing??'south',vertical=f==='up'||f==='down',shape=s.properties.shape;
 const sides=chute||vertical?Object.keys(yaw):[f];
 return sides.map(side=>{
  let point:Vector3,rotation:Matrix4;
  if(belt&&shape==='extended'){
   point=new Vector3(0,7.5/16,5/16).applyMatrix4(RY(yaw[f]??0)).addScalar(.5);
   rotation=RY(yaw[f]??0).multiply(RX(90));
  }else{
   const xyz=chute?[8,11,15.5]:vertical?[8,f==='down'?14:2,15.5]:belt?(shape==='retracted'?[8,13,7.5]:[8,12,8.675]):[8,12.2,8.55];
   point=new Vector3(...xyz.map(n=>n/16-.5) as [number,number,number]).applyMatrix4(RY(yaw[side]??0)).addScalar(.5);
   rotation=RY((yaw[side]??0)+180);
   if(!chute&&!vertical&&(!belt||shape==='pushing'||shape==='pulling'))rotation.multiply(RX(-22.5));
  }
  return T(point.x,point.y,point.z).multiply(rotation).multiply(new Matrix4().makeScale(.5,.5,.5));
 });
}
export function filterDisplay(s:State,b:Block,res:Resources,notes:Set<string>,modelParts:Surface[]=[],world?:Neighborhood):Surface[]{
 const out:Surface[]=[];
 // Andesite funnels inherit dormant behaviour data. Factory gauges render
 // their own per-panel filters, and a sideways saw has no active filter slot.
 if(isUnfilteredFunnel(s.name)||s.name==='create:factory_gauge'||s.name==='create:mechanical_saw'&&s.properties.facing!=='up')return out;
 for(const {side,data:n} of entries(s,b)){
  const id=itemId(n.Filter);
  if(!id&&!quantitySlot(s))continue;
  let frames=isShopCloth(s)?shopFilterFrame(b,n.Facing,world,res):filterSlotFrames(s,side);
  if(!frames.length)frames=markedFilterFrames(modelParts,side);
  if(!frames.length){
   if(!id)continue;
   const marker=filterMarkerFrame(side);
   out.push({geometry:new PlaneGeometry(.82,.22).applyMatrix4(marker.clone().multiply(T(0,-.36,-.02)).multiply(RY(180))),texture:'__filter_marker__',valueLabel:{text:'过滤',color:'#ffcb76',outline:true},unlit:true});
   frames=[marker];
   notes.add('带“过滤”字样的图标是查看器标记；已从蓝图读取物品，模型未提供可定位的原生槽位。');
  }
  let blockItem=false;
  if(id)try{blockItem=!res.model(id.replace(':',':item/')).generated;}catch{/* Missing model remains a visible placeholder below. */}
  for(const frame of frames){
   if(id){const scale=(blockItem?1:.5)+1/64,custom=/^create:(shaft|cogwheel|large_cogwheel)$/.test(id)||/_fence$|_button$/.test(id)||id==='minecraft:end_rod'?-.1:0;
    const m=frame.clone().multiply(new Matrix4().makeScale(scale,scale,scale)).multiply(T(0,0,(blockItem?0:-.15)+custom));
    try{for(const p of itemIconSurfaces(id,res,'fixed')){p.geometry.applyMatrix4(m);out.push(p);}}
    catch(e){notes.add(`过滤槽物品 ${id}：${(e as Error).message}`);out.push({geometry:new BoxGeometry(.5,.5,.02).applyMatrix4(m),texture:'__placeholder__',color:0xff34cb});}
   }
   // The viewer shows saved count labels persistently, rather than requiring a wrench hover.
   if(!quantitySlot(s)||typeof n.FilterAmount!=='number'||!Number.isFinite(n.FilterAmount)||n.FilterAmount<0||s.name==='create:brass_funnel'&&s.properties.extracting==='false')continue;
   const filter=id==='create:filter'||id==='create:attribute_filter',max=n.Filter?.components?.['minecraft:max_stack_size']??(filter||!id?64:undefined);
   const text=n.FilterAmount===0||!!n.UpTo&&n.FilterAmount===max?'*':String(n.FilterAmount);
   const width=Math.max(6,text.length*6),scale=id?1.5:1.65;
   let x=17.5-width,y=-5,z=7;
   if(filter){x-=5;y+=8;}else if(!id){x-=15;y-=1;z-=2.75;}else{x-=7;y+=10;if(blockItem)z+=10.25;}
   if(text==='*'){x--;y+=3;}
   // ValueBox uses negative font scale on all three axes; flip glyph Y locally.
   const m=frame.clone().multiply(new Matrix4().makeScale(-1/64,-1/64,-1/64)).multiply(T(x+width*scale/2,y+8*scale/2,z)).multiply(new Matrix4().makeScale(scale,-scale,1));
   out.push({geometry:new PlaneGeometry(width,8).applyMatrix4(m),texture:'__filter_count__'+text,valueLabel:{text,color:'#ededed',outline:true},unlit:true});
  }
 }
 if(out.length)notes.add(quantitySlot(s)?'过滤槽显示保存的物品与数量；* 表示不限数量。':'过滤槽显示蓝图保存的物品。');
 return out;
}
