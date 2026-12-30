import {plain} from './nbt.ts';
import type {Block} from './blueprint.ts';
import {directions,Neighborhood,offset} from './neighborhood.ts';

export const isChute=(id:string)=>id==='create:chute'||id==='create:smart_chute';
/** Item direction of every chute: 1 up, -1 down, 0 unknown. */
export function chuteFlows(world:Neighborhood,speeds:ReadonlyMap<Block,number>){
  return new Map([...chuteAir(world,speeds).air].map(([b,total])=>[b,Number.isFinite(total)?(total>0?1:-1):0] as const));
}
/** Push + pull on every chute in RPM (NaN: a fan's speed is unknown) and the chute each one drops into. */
export function chuteAir(world:Neighborhood,speeds:ReadonlyMap<Block,number>){
  const blocks=world.blueprint.blocks.filter(b=>isChute(world.at(b.pos).name)).sort((a,b)=>a.pos[1]-b.pos[1]);
  const lower=new Map<Block,Block>(),inputs=new Map<Block,Block[]>();
  for(const b of blocks){
    const face=directions[world.at(b.pos).properties.facing]??directions.down;
    const next=world.blockAt(offset(b.pos,[-face[0],-1,-face[2]]));
    if(!next||!isChute(world.at(next.pos).name))continue;
    lower.set(b,next);
    let list=inputs.get(next);if(!list)inputs.set(next,list=[]);list.push(b);
  }
  // A missing fan speed is unknown. NaN propagates only along the affected branches.
  function fan(b:Block,side:'up'|'down'){
    const other=world.blockAt(offset(b.pos,directions[side]));
    if(!other)return;
    const s=world.at(other.pos);
    if(s.name!=='create:encased_fan'||s.properties.facing!==(side==='up'?'down':'up'))return;
    return speeds.get(other)??plain(other.nbt)?.Speed??NaN;
  }
  const push=new Map<Block,number>(),pull=new Map<Block,number>(),air=new Map<Block,number>();
  for(const b of blocks){
    const target=lower.get(b);
    push.set(b,fan(b,'down')??(target?push.get(target)!/inputs.get(target)!.length:0));
  }
  for(let i=blocks.length-1;i>=0;i--){
    const b=blocks[i],suction=fan(b,'up')??(inputs.get(b)??[]).reduce((sum,n)=>sum+pull.get(n)!,0);
    pull.set(b,suction);
    air.set(b,suction+push.get(b)!);
  }
  return {air,lower,inputs};
}
