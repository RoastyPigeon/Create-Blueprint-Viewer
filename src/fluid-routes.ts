// Fluid routes for the logistics view: pipes, pumps, valves and the containers they open into.
// Create 6.0.8 / 6.0.10: FluidPipeBlock saves its connections as six boolean properties, while
// glass pipes, pumps, valves and smart pipes are straight along one axis.
import type {LocalReads} from './debug/local-reads.ts';
import {isTank} from './block-families.ts';
import {isFluidContainer,savesTank} from './containers.ts';
import type {Block,Blueprint,State} from './blueprint.ts';
import {Neighborhood,directions,opposite,axisOf,offset} from './neighborhood.ts';
import {isMultiblock,multiblockRoot} from './multiblocks.ts';
import type {DynamicStructure} from './dynamic-structures.ts';
import {redstoneLocked} from './redstone-lock.ts';

export interface FluidEdge {from:Block;to:Block;
  /** Face of `from` the edge leaves through. */
  face:string;
  /** 1: flows from → to, -1: to → from, 0: unknown (no pump, or pumps disagree). */
  dir:number}
export interface FluidRoutes {
  groups:FluidEdge[][];
  byBlock:Map<Block,number>;
  /** Container blocks (a whole tank, a basin, a drain…) joined into the routes, by group. */
  containers:Map<Block,Block[]>;
  /** Every network a container is connected to (a pipe is on one only). */
  attached:Map<Block,Set<number>>;
  /** Pipe faces open to the world that a pump reaches: 1 pours out, -1 draws in. */
  opens:{pipe:Block;face:string;dir:number;group:number}[];
}

const savedPipes=new Set(['create:fluid_pipe','create:encased_fluid_pipe']);
const axes=['x','y','z'] as const;
/** FluidValveBlock.getPipeAxis: the axes other than the facing axis, first or second by AXIS_ALONG_FIRST_COORDINATE. */
function valveAxis(s:State){
  const rest=axes.filter(a=>a!==axisOf(s.properties.facing??'north'));
  return s.properties.axis_along_first_coordinate==='true'?rest[1]:rest[0];
}
/** Open faces of a pipe part, or undefined when the block is not one. */
export function pipeFaces(s:State):string[]|undefined{
  const all=Object.keys(directions);
  if(savedPipes.has(s.name))return all.filter(d=>s.properties[d]==='true');
  const along=(axis:string|undefined)=>axis?all.filter(d=>axisOf(d)===axis):[];
  switch(s.name){
    case 'create:glass_fluid_pipe':return along(s.properties.axis);
    case 'create:mechanical_pump':return along(s.properties.facing&&axisOf(s.properties.facing));
    case 'create:smart_fluid_pipe':return along(s.properties.face==='wall'?'y':s.properties.facing&&axisOf(s.properties.facing));
    case 'create:fluid_valve':return along(valveAxis(s));
  }
}
const pfi='create:portable_fluid_interface';
/** Pipes and pumps on an assembled structure do not work; its tanks are reached through portable fluid interfaces only. */
export type PipeDecision={pos:Block['pos'];face:string};
export function fluidRoutes(whole:Blueprint,assembled:ReadonlySet<DynamicStructure>=new Set(),powered?:ReadonlyMap<Block,boolean>,cache?:LocalReads<PipeDecision>):FluidRoutes{
  const moving=new Set([...assembled].flatMap(s=>s.members));
  const bp=moving.size?{...whole,blocks:whole.blocks.filter(b=>!moving.has(b))}:whole;
  const world=new Neighborhood(bp),faces=new Map<Block,string[]>();
  for(const b of bp.blocks){const f=pipeFaces(bp.palette[b.state]);if(f)faces.set(b,f);}
  // A multiblock tank is one container: route every connection to its controller.
  const unit=(b:Block)=>isMultiblock(bp.palette[b.state])?multiblockRoot(world,b)??b:b;
  const tankParts=new Map<Block,Block[]>();
  for(const b of bp.blocks)if(isMultiblock(bp.palette[b.state])){
    const root=unit(b),list=tankParts.get(root);
    if(list)list.push(b);else tankParts.set(root,[b]);
  }
  const neighbors=new Map<Block,Map<Block,string>>(),link=(a:Block,b:Block,face:string)=>{
    (neighbors.get(a)??neighbors.set(a,new Map()).get(a)!).set(b,face);
    (neighbors.get(b)??neighbors.set(b,new Map()).get(b)!).set(a,opposite[face]);
  };
  const lookup=(p:Block['pos'])=>world.blockAt(p),scan=cache?.begin(bp,lookup),at=scan?.read??lookup;
  for(const [b,open] of faces){
    const prior=scan?.start(b);
    if(prior){
      for(const {pos,face} of prior)link(b,unit(lookup(pos)!),face);
      continue;
    }
    for(const d of open){
      const other=at(offset(b.pos,directions[d]));if(!other)continue;
      const otherFaces=faces.get(other);
      if(otherFaces&&!otherFaces.includes(opposite[d]))continue;
      // A saved pipe connection means Create found a fluid handler there; straight parts need a known container.
      const s=bp.palette[other.state];
      if(otherFaces||savedPipes.has(bp.palette[b.state].name)||isFluidContainer(s)||savesTank(other)){
        scan?.record({pos:other.pos,face:d});
        link(b,unit(other),d);
      }
    }
  }
  scan?.stop();
  // Directions: each pump pushes towards its facing and pulls from behind, through pipes up to 16 blocks.
  const flow=new Map<string,number>(),key=(a:Block,b:Block)=>a.pos.join(',')+'>'+b.pos.join(',');
  const mark=(a:Block,b:Block)=>{
    const forward=key(a,b),back=key(b,a);
    if(flow.get(back)===1||flow.get(forward)===-1){flow.set(forward,0);flow.set(back,0);return false;}
    if(flow.get(forward)===0)return false;
    flow.set(forward,1);flow.set(back,-1);return true;
  };
  // FluidPropagator.isOpenEnd: nothing solid ahead, and the block there can be replaced or is waterlogged.
  const openEnds=new Map<Block,Map<string,number>>();
  const markOpen=(pipe:Block,push:boolean,only=faces.get(pipe)!)=>{
    for(const d of only){
      const other=world.blockAt(offset(pipe.pos,directions[d]));
      if(other&&neighbors.get(pipe)?.has(unit(other)))continue;
      const s=other&&bp.palette[other.state],wet=!!s&&(/^minecraft:(?:water|lava)$/.test(s.name)||s.properties.waterlogged==='true');
      if(s&&!wet&&!/^minecraft:(?:air|cave_air|void_air)$/.test(s.name))continue;
      if(other&&faces.has(other))continue;
      if(!push&&!wet)continue; // Drawing in needs a fluid there.
      const list=openEnds.get(pipe)??openEnds.set(pipe,new Map()).get(pipe)!,dir=push?1:-1;
      list.set(d,list.has(d)&&list.get(d)!==dir?0:dir);
    }
  };
  for(const [pump,open] of faces){
    const s=bp.palette[pump.state];
    if(s.name!=='create:mechanical_pump'||!s.properties.facing)continue;
    for(const push of [true,false]){
      const face=push?s.properties.facing:opposite[s.properties.facing];
      if(!open.includes(face))continue;
      const first=[...neighbors.get(pump)??[]].find(([,f])=>f===face)?.[0];
      if(!first){markOpen(pump,push,[face]);continue;}
      const queue:[Block,Block,number][]=[[pump,first,1]],seen=new Set([pump]);
      while(queue.length){
        const [from,to,depth]=queue.shift()!;
        if(push?!mark(from,to):!mark(to,from))continue;
        if(seen.has(to)||depth>=16||!faces.has(to)||bp.palette[to.state].name==='create:mechanical_pump')continue;
        seen.add(to);markOpen(to,push);
        for(const next of neighbors.get(to)?.keys()??[])if(!seen.has(next))queue.push([to,next,depth+1]);
      }
    }
  }
  // Groups: connected pipes; containers join groups but do not join two pipe networks to each other.
  const byBlock=new Map<Block,number>(),groups:FluidEdge[][]=[],groupContainers=new Map<Block,Block[]>(),attached=new Map<Block,Set<number>>();
  const attach=(b:Block,index:number)=>{if(!byBlock.has(b))byBlock.set(b,index);(attached.get(b)??attached.set(b,new Set()).get(b)!).add(index);};
  for(const start of faces.keys()){
    if(byBlock.has(start))continue;
    const index=groups.length,edges:FluidEdge[]=[],stack=[start],done=new Set<string>();
    byBlock.set(start,index);
    while(stack.length){
      const b=stack.pop()!;
      for(const next of neighbors.get(b)?.keys()??[]){
        const k=[key(b,next),key(next,b)].sort()[0];
        if(!done.has(k)){done.add(k);edges.push({from:b,to:next,face:neighbors.get(b)!.get(next)!,dir:flow.get(key(b,next))??0});}
        if(!faces.has(next)){
          const parts=tankParts.get(next)??[next];
          for(const p of parts)attach(p,index);
          groupContainers.set(next,parts);continue;
        }
        if(!byBlock.has(next)){byBlock.set(next,index);stack.push(next);}
      }
    }
    groups.push(edges);
  }
  // Docked interfaces: two facing ones, two or three blocks apart with nothing between, join the structure's tanks to the pipes.
  if(moving.size){
    const all=new Neighborhood(whole),inner=[...assembled].sort((a,b)=>a.members.length-b.members.length),owner=new Map<Block,DynamicStructure>();
    for(const s of inner)for(const b of s.members)if(!owner.has(b))owner.set(b,s);
    for(const s of assembled){
      const own=s.members.filter(b=>owner.get(b)===s),tanks=own.filter(b=>isTank(whole.palette[b.state].name));
      for(const port of own){
        const p=whole.palette[port.state],step=p.name===pfi?directions[p.properties.facing]:undefined;
        if(!step)continue;
        for(let distance=1;distance<=3;distance++){
          const station=all.blockAt(offset(port.pos,step.map(x=>x*distance) as Block['pos']));
          if(!station||whole.palette[station.state].name.endsWith(':air'))continue;
          const q=whole.palette[station.state];
          if(distance>=2&&q.name===pfi&&q.properties.facing===opposite[p.properties.facing]&&!moving.has(station)&&!redstoneLocked(station,q,powered)){
            let index=byBlock.get(station);
            if(index===undefined){index=groups.length;groups.push([]);byBlock.set(station,index);}
            groups[index].push({from:station,to:port,face:q.properties.facing,dir:0});
            for(const b of [port,...tanks])attach(b,index);
            attach(station,index);
            groupContainers.set(port,[port,...tanks]);
          }
          break;
        }
      }
    }
  }
  const opens=[...openEnds].flatMap(([pipe,list])=>[...list].map(([face,dir])=>({pipe,face,dir,group:byBlock.get(pipe)!})));
  return {groups,byBlock,containers:groupContainers,attached,opens};
}

/**
 * The networks a fluid passes through, from a picked pipe or container: a container with one network it can go on into
 * (or, looking back, one it can come from) does not end the route, like a buffer on an item route.
 */
export function fluidChain(routes:FluidRoutes,picked:Block):Set<number>{
  // How each network touches each container: 1 pours in, -1 draws out, 0 unknown or both.
  const touch=new Map<Block,Map<number,number>>(),of=new Map<number,Block[]>();
  for(const [index,edges] of routes.groups.entries())for(const e of edges){
    for(const [c,dir] of [[e.to,e.dir],[e.from,-e.dir]] as const){
      if(!routes.containers.has(c))continue;
      const list=touch.get(c)??touch.set(c,new Map()).get(c)!;
      if(!list.has(index)){list.set(index,dir);(of.get(index)??of.set(index,[]).get(index)!).push(c);}
      else if(list.get(index)!==dir)list.set(index,0);
    }
  }
  const out=new Set<number>(),starts=routes.attached.get(picked)??(routes.byBlock.has(picked)?[routes.byBlock.get(picked)!]:[]);
  const root=[...routes.containers].find(([,parts])=>parts.includes(picked))?.[0];
  for(const start of starts){
    out.add(start);
    for(const forward of [true,false]){
      // From a container, each network is followed away from it.
      if(root&&touch.get(root)?.get(start)===(forward?1:-1))continue;
      const seen=new Set([start]),queue=[start];
      for(const group of queue){
        out.add(group);
        for(const c of of.get(group)??[]){
          if(c===root)continue;
          const list=touch.get(c)!;
          if(list.get(group)===(forward?-1:1))continue;
          const onward=[...list].filter(([g,d])=>g!==group&&d!==(forward?1:-1)).map(([g])=>g);
          if(onward.length===1&&!seen.has(onward[0])){seen.add(onward[0]);queue.push(onward[0]);}
        }
      }
    }
  }
  return out;
}
