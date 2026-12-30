import type {Block,Blueprint} from './blueprint.ts';
import type {DynamicStructure} from './dynamic-structures.ts';
import {directions} from './neighborhood.ts';
import {plain,type Tag} from './nbt.ts';

type Pos=Block['pos'];
export interface SavedVisit {pos?:Pos;name?:string;rank:number}
function position(raw:any):Pos|undefined{
  if(typeof raw==='bigint')return [Number(BigInt.asIntN(26,raw>>38n)),Number(BigInt.asIntN(12,raw)),Number(BigInt.asIntN(26,raw>>12n))];
  const coords=Array.isArray(raw)||raw instanceof Int32Array?Array.from(raw):[raw?.X,raw?.Y,raw?.Z];
  return coords.length===3&&coords.every(Number.isSafeInteger)?coords as Pos:undefined;
}
export function savedVisits(c:any):SavedVisit[]|undefined{
  if(!Array.isArray(c?.Actors))return;
  const names=new Map<string,string>();
  for(const entry of Array.isArray(c.Blocks?.BlockList)?c.Blocks.BlockList:[]){
    if(!entry)continue;
    const p=position(entry.Pos),name=c.Blocks?.Palette?.[entry.State]?.Name;
    if(p&&typeof name==='string')names.set(p.join(','),name);
  }
  return c.Actors.map((a:any,i:number)=>{const pos=position(a?.Pos);return {pos,name:pos&&names.get(pos.join(',')),rank:i+1};});
}
interface SavedGroup {entity:string;anchor?:Pos;visits:SavedVisit[]}
const records=new WeakMap<Blueprint,SavedGroup[]>();
export function savedGroups(bp:Blueprint){
  let result=records.get(bp);if(result)return result;
  result=[];records.set(bp,result);
  function visit(n:any){
    const visits=savedVisits(n?.Contraption);if(visits)result!.push({entity:String(n.id??'动态结构'),anchor:position(n.Contraption.Anchor),visits});
    if(Array.isArray(n?.Passengers))for(const passenger of n.Passengers)visit(passenger);
  }
  const list=(bp.root?.value as Record<string,Tag>|undefined)?.entities;
  if(list?.type===9)for(const entry of list.value as Tag[])visit(plain((entry.value as Record<string,Tag>).nbt));
  return result;
}

const knownActors=new Set(['mechanical_drill','mechanical_saw','mechanical_harvester','mechanical_plough','deployer','andesite_funnel','brass_funnel','portable_storage_interface'].map(n=>'create:'+n));
const chassis=new Set(['create:linear_chassis','create:secondary_linear_chassis']);
const passive=new Set(['minecraft:barrel','minecraft:chest','minecraft:stone','create:chute','create:smart_chute','create:framed_glass','create:andesite_casing','create:brass_casing','minecraft:oak_planks','minecraft:iron_block']);
const offset=(p:Pos,v:Pos,n=1)=>p.map((x,i)=>x+v[i]*n) as Pos;
const cache=new WeakMap<DynamicStructure,Map<Block,number>>();
export function predictedVisits(bp:Blueprint,s:DynamicStructure){
  const cached=cache.get(s);if(cached)return cached;
  const ranks=new Map<Block,number>();cache.set(s,ranks);
  const anchor=bp.palette[s.anchor.state],cart=anchor.name==='create:cart_assembler';
  if(!cart&&!['create:gantry_carriage','create:mechanical_bearing','create:windmill_bearing'].includes(anchor.name))return ranks;
  const front=directions[cart?'up':anchor.properties.facing];if(!front||s.children.length||s.members.length>=2048)return ranks;
  const cells=new Map(s.members.map(b=>[b.pos.join(','),b]));
  const dirs=Object.values(directions),seen=new Set<Block>(),queue:Block[]=[];
  const at=(p:Pos)=>cells.get(p.join(','));
  function enqueue(b?:Block){if(b&&!seen.has(b)){seen.add(b);queue.push(b);}}
  enqueue(at(offset(s.anchor.pos,front)));
  let rank=0;
  for(let i=0;i<queue.length;i++){
    const b=queue[i],state=bp.palette[b.state],id=state.name,p=state.properties;
    if(knownActors.has(id))ranks.set(b,++rank);
    else if(!passive.has(id)&&!chassis.has(id)){ranks.clear();return ranks;}
    if(chassis.has(id)){
      const axis=['x','y','z'].indexOf(p.axis),range=plain(b.nbt)?.ScrollValue;
      if(axis<0||!Number.isInteger(range)||range<0||range>4096){ranks.clear();return ranks;}
      for(const d of dirs){
        const next=at(offset(b.pos,d));if(next&&bp.palette[next.state].name===id&&bp.palette[next.state].properties.axis===p.axis)enqueue(next);
      }
      for(const [face,sign] of [['sticky_top',1],['sticky_bottom',-1]] as const){
        if(p[face]!=='true')continue;
        const d:Pos=[0,0,0];d[axis]=sign;
        for(let n=1;n<=range;n++){const next=at(offset(b.pos,d,n));if(!next||bp.palette[next.state].name.endsWith('_belt_funnel'))break;enqueue(next);}
      }
    }
    for(const d of dirs){
      const pos=offset(b.pos,d),next=at(pos);
      if(next&&bp.glue?.some(r=>[b.pos,pos].every(q=>q.every((x,i)=>x+.5>=r.min[i]&&x+.5<r.max[i]))))enqueue(next);
    }
  }
  // Extra or missing capture rules can change all later ordinals.
  if(s.members.some(b=>!seen.has(b)))ranks.clear();
  return ranks;
}
