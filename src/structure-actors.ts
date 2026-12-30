import type {Block,Blueprint} from './blueprint.ts';
import {directions} from './neighborhood.ts';
import {savedGroups,savedVisits,predictedVisits} from './actor-visits.ts';
import {plain} from './nbt.ts';
import type {DynamicStructure} from './dynamic-structures.ts';

const actions:Record<string,[string,number]>={
  'create:mechanical_drill':['破坏 · 掉落物可收入结构库存',.65],
  'create:mechanical_saw':['切割 · 掉落物可收入结构库存',.65],
  'create:mechanical_harvester':['收割 · 收获物可收入结构库存',.45],
  'create:mechanical_plough':['清理或耕地 · 掉落物可收入结构库存',.45],
  'create:deployer':['',2],
};
export const motionNames:Record<string,string>={unknown:'未指定运动',east:'向东平移',west:'向西平移',north:'向北平移',south:'向南平移',up:'向上平移',down:'向下平移',positive:'绕轴正转',negative:'绕轴反转'};
export interface ActorRow {block:Block;label:string;position:Block['pos'];action:string;source?:'已保存'|'按组装推算';phase?:number}
export function structureActors(bp:Blueprint,s:DynamicStructure,owners:Map<Block,DynamicStructure>,motion:string,visitOrder=false){
  const rows:ActorRow[]=[],anchor=bp.palette[s.anchor.state],axis=directions[anchor.properties.facing];
  const rotating=motion==='positive'||motion==='negative',travel=directions[motion];
  for(const block of s.members){
    if(owners.get(block)!==s)continue;
    const state=bp.palette[block.state],rule=actions[state.name];if(!rule)continue;
    const face=directions[state.properties.facing],center=block.pos.map(v=>v+.5);
    const position=center.map((v,i)=>v+(face?.[i]??0)*.55) as Block['pos'];
    const point=center.map((v,i)=>v+(face?.[i]??0)*rule[1]-s.anchor.pos[i]-.5);
    let phase:number|undefined;
    if(face&&travel)phase=-point.reduce((sum,v,i)=>sum+v*travel[i],0);
    if(face&&rotating&&axis&&anchor.name.endsWith('_bearing')){
      const i=axis.findIndex(v=>v!==0),u=(i+1)%3,v=(i+2)%3;
      if(Math.hypot(point[u],point[v])>1e-6){
        const turn=Math.PI*2;
        phase=((Math.atan2(point[v],point[u])*axis[i]*(motion==='positive'?-1:1))%turn+turn)%turn;
      }
    }
    const action=state.name==='create:deployer'?(plain(block.nbt)?.Mode==='PUNCH'?'左键攻击 · 可从库存补充手持物':'右键使用 · 可从库存补充手持物'):rule[0];
    rows.push({block,label:'?',position,action,phase:phase===undefined?undefined:Math.round(phase*1e6)});
  }
  if(visitOrder){
    const origin=s.anchor.pos.map((v,i)=>v+(anchor.name.endsWith('_bearing')?(axis?.[i]??0):0));
    const relative=(b:Block)=>b.pos.map((v,i)=>v-origin[i]).join(',');
    const local=savedVisits(plain(s.anchor.nbt)?.Contraption);
    const matches=savedGroups(bp).filter(group=>group.anchor?.join(',')===origin.join(',')&&rows.length&&rows.every(r=>
      group.visits.some(v=>v.pos?.join(',')===relative(r.block)&&v.name===bp.palette[r.block.state].name)));
    const saved=local??(matches.length===1?matches[0].visits:undefined);
    const predicted=saved||matches.length>1?undefined:predictedVisits(bp,s);
    for(const row of rows){
      const hit=saved?.filter(v=>v.pos?.join(',')===relative(row.block)&&v.name===bp.palette[row.block.state].name);
      const rank=hit?.length===1?hit[0].rank:predicted?.get(row.block);
      row.label=rank===undefined?'?':String(rank);
      if(rank!==undefined)row.source=saved?'已保存':'按组装推算';
    }
    return rows.sort((a,b)=>(Number(a.label)||Infinity)-(Number(b.label)||Infinity));
  }
  rows.sort((a,b)=>(a.phase??Infinity)-(b.phase??Infinity)||a.block.pos[0]-b.block.pos[0]||a.block.pos[1]-b.block.pos[1]||a.block.pos[2]-b.block.pos[2]);
  let rank=0,previous:number|undefined;
  for(const row of rows)if(row.phase!==undefined){if(row.phase!==previous)rank++;previous=row.phase;row.label=String(rank);}
  return rows;
}
