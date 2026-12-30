import {outletClear,beltMotion as beltDirection,fixedDirectInput} from './basin-outlet.ts';
import type {LocalReads} from './debug/local-reads.ts';
import {accessPort,addonStorage,crusher,drain,inventory,packager,platformInputs,processingSaw,psi,savesItems,shipping,storageReceiver,tunnel} from './containers.ts';
import {isItemBelt as belt,isBeltFunnel,isFilteredPassage,isFunnel,isLockablePassage,isPlainFunnel,isSharedOnContraption,isStorageBlock,isVault} from './block-families.ts';
import {redstoneLocked} from './redstone-lock.ts';
import {stationIndex} from './efficiency/stations.ts';
import {cargoKinds,ITEMS} from './cargo-kinds.ts';
import {solidSide} from './solid-sides.ts';
import {crafterTarget} from './adjacent-components.ts';
import {multiblockRoot} from './multiblocks.ts';
import {frogTarget} from './frogport.ts';
import {chuteFlows,isChute} from './chute-flow.ts';
import {sidedFilters} from './machine-filter-slots.ts';
import type {DynamicStructure} from './dynamic-structures.ts';
import type {Block, Blueprint, State} from './blueprint.ts';
import {plain,type Tag} from './nbt.ts';
import {Neighborhood, directions, opposite, offset} from './neighborhood.ts';
import {readFilter} from './machine-config.ts';
import {targetReader} from './machine-targets.ts';

export interface TransportContainer {members:Block[];size:number[];inputs:number;outputs:number;both:number;unknown:number}
export interface TransportEdge {fromPoint?:Block['pos'];toPoint?:Block['pos'];fromAnchor?:Block;toAnchor?:Block;from:Block; to:Block; directed:boolean; requiresRotation?:boolean; storageBothWays?:boolean}
const chute=(s:State)=>isChute(s.name);
const transfer=(s:State)=>inventory(s)||belt(s)||chute(s);
function beltMotion(s:State,b:Block,speeds:ReadonlyMap<Block,number>){
  return beltDirection(s,b,speeds.get(b));
}
type Pos=Block['pos'];
export type RouteDecision=
 | {kind:'join';from:Pos;to:Pos;directed:boolean;requiresRotation:boolean}
 | {kind:'exit';from:Pos;side:string}
 | {kind:'drain';from:Pos;to:Pos};
export function transportRoutes(bp:Blueprint,speeds:ReadonlyMap<Block,number>=new Map(),assembled:ReadonlySet<DynamicStructure>=new Set(),simulatedPower:ReadonlyMap<Block,boolean>=new Map(),solid:(s:State,face:string)=>boolean|undefined=solidSide,isPackageId?:(id:string)=>boolean,cache?:LocalReads<RouteDecision>){
  const world=new Neighborhood(bp), neighbors=new Map<Block,Set<Block>>(), edges=new Map<string,TransportEdge>();
  const blocked=new Set<Block>();
  const unavailableCrafter=(b:Block)=>bp.palette[b.state].name==='minecraft:crafter'&&bp.dataVersion!==undefined&&bp.dataVersion<=3465;
  const exits=new Map<Block,Set<string>>();
  // Add-ons may register a different block while reusing a Create block entity.
  // Only reuse recognised behaviour IDs; model names and textures say nothing about ports.
  const portStates=new Map<Block,State>();
  for(const block of bp.blocks){
    const original=bp.palette[block.state];
    if(original.name.startsWith('create:')||original.name.startsWith('minecraft:'))continue;
    if(block.nbt?.type!==10)continue;
    const entityId=(block.nbt.value as Record<string,Tag>).id?.value;
    if(typeof entityId==='string'&&(platformInputs.has(entityId)||entityId===crusher))
      portStates.set(block,{...original,name:entityId});
    else if(!isVault(original.name)&&original.name!==accessPort){
      if(savesItems(block))portStates.set(block,{...original,name:addonStorage});
    }
  }
  const state=(b:Block)=>portStates.get(b)??bp.palette[b.state];
  function locked(b:Block){
    const simulated=simulatedPower.get(b);
    if(simulated!==undefined)return simulated;
    const s=state(b);
    return redstoneLocked(b,s)||s.properties.powered==='true';
  }
  const lookup=(p:Pos)=>world.blockAt(p);
  const input=(b:Block)=>[speeds.get(b),simulatedPower.get(b),flow.get(b),crusherPaths.get(b)].join('|');
  const scan=cache?.begin(bp,lookup,input,solid),read=scan?.read??lookup;
  const at=(b:Block,step:number[])=>read(offset(b.pos,step));
  const open=(block:Block|undefined)=>!block||/^minecraft:(?:air|cave_air|void_air|water|lava)$/.test(state(block).name);
  function markExit(block:Block,side:string){
    scan?.record({kind:'exit',from:block.pos,side});
    if(!directions[side]||blocked.has(block))return;
    // Carried funnels, droppers and dispensers have their own movement behaviour; nothing else ejects while moving.
    if(moving.has(block)&&!(isPlainFunnel(state(block).name)||['minecraft:dropper','minecraft:dispenser'].includes(state(block).name)))return;
    let sides=exits.get(block);
    if(!sides)exits.set(block,sides=new Set());
    sides.add(side);
  }
  // A head-on belt funnel stops travel even if its filter refuses the stack.
  function intercepted(block:Block,travel:string){
    const upper=at(block,directions.up);
    if(!upper)return false;
    const funnel=state(upper);
    return isBeltFunnel(funnel.name)
      &&funnel.properties.shape!=='pushing'&&funnel.properties.facing===opposite[travel];
  }
  const flow=chuteFlows(world,speeds);
  function acceptsChuteHandoff(b:Block){
    const s=state(b),p=s.properties;
    if(!chute(s))return false;
    if(s.name==='create:chute'&&p.facing!=='down'&&p.shape!=='intersection')return false;
    const above=at(b,directions.up);
    if(above&&chute(state(above))&&(state(above).properties.facing??'down')==='down')return false;
    return flow.get(b)!==1||!['north','south','east','west'].some(side=>{
      const d=directions[side],input=at(b,[d[0],1,d[2]]);
      return input&&chute(state(input))&&state(input).properties.facing===side;
    });
  }
  // Create resets an inactive controller to DOWN even between vertically stacked wheels.
  // On assembly the wheel axis crossed with the wheel-to-gap direction determines travel.
  // The controller between two wheels takes the items, but the wheels are the machine one sees.
  const wheelsOf=new Map<Block,Block[]>();
  const crusherPaths=new Map<Block,string[]>();
  for(const gap of bp.blocks){
    const s=state(gap);
    if(s.name!==crusher)continue;
    let paths=s.properties.valid==='false'?[]:[s.properties.facing];
    for(const [i,side] of ['east','up','south'].entries()){
      const lo=at(gap,directions[opposite[side]]),hi=at(gap,directions[side]);
      if(!lo||!hi||[lo,hi].some(b=>state(b).name!=='create:crushing_wheel'))continue;
      wheelsOf.set(gap,[lo,hi]);
      const axis=state(lo).properties.axis,j=['x','y','z'].indexOf(axis);
      if(j<0||i===j||state(hi).properties.axis!==axis)continue;
      const positive=['east','up','south'][3-i-j];
      const forward=(i-j+3)%3===1?positive:opposite[positive];
      const rpm=(wheel:Block)=>speeds.get(wheel)??plain(wheel.nbt)?.Speed;
      const low=rpm(lo),high=rpm(hi);
      if(speeds.get(lo)===0||speeds.get(hi)===0)paths=[];
      else if(Number.isFinite(low)&&low&&Number.isFinite(high)&&high){
        paths=Math.sign(low)===Math.sign(high)?[]:[low>0?forward:opposite[forward]];
      }else if(s.properties.valid==='false')paths=[forward,opposite[forward]];
      break;
    }
    crusherPaths.set(gap,paths);
  }
  // undefined: no direct input. false: a port exists but rejects this approach.
  function directInput(target:Block|undefined,travel:string):boolean|undefined{
    if(!target)return;
    const s=state(target),p=s.properties;
    if(belt(s))return beltMotion(s,target,speeds)!==opposite[travel];
    if(chute(s))return acceptsChuteHandoff(target);
    if(s.name===crusher)return crusherPaths.get(target)?.some(side=>side==='down'||side===travel)??false;
    return fixedDirectInput(s);
  }
  // BeltInventory.resolveEnding and ItemDrainBlockEntity.tick: with nothing to take the stack, it drops out unless the
  // block ahead closes that side. Funnels always count as takers, even when they refuse.
  function dropsTowards(next:Block|undefined,side:string){
    if(!next||open(next))return true;
    if(directInput(next,side)!==undefined||isFunnel(state(next).name))return false;
    return solid(bp.palette[next.state],opposite[side])===false;
  }
  function peers(b:Block){
    let list=neighbors.get(b);if(!list)neighbors.set(b,list=new Set());return list;
  }
  function share(a:Block,b:Block){if(carriedStorage.has(a)||carriedStorage.has(b))return;peers(a).add(b);peers(b).add(a);}
  // Each carried inventory is exposed at the interfaces of its innermost structure.
  // Only docking or item transfers draw lines; shared storage has no internal route.
  const sharedInventories:{structure:DynamicStructure;ports:Block[];storage:Block[]}[]=[];
  const mobilePorts:Block[]=[];
  const carriedStorage=new Set<Block>();
  const moving=new Map<Block,DynamicStructure>();
  // When assemblies overlap, the innermost actively assembled structure owns the block.
  for(const structure of [...assembled].sort((a,b)=>b.members.length-a.members.length)){
    for(const b of structure.members)moving.set(b,structure);
  }
  for(const structure of assembled){
    const own=structure.members.filter(b=>moving.get(b)===structure);
    const ports=own.filter(b=>state(b).name===psi);
    const storage:Block[]=[];
    mobilePorts.push(...ports);
    for(const port of ports.slice(1))share(ports[0],port);
    for(const b of own){
      const id=state(b).name;
      if(isSharedOnContraption(id)){storage.push(b);carriedStorage.add(b);}
    }
    if(storage.length||ports.length)sharedInventories.push({structure,ports,storage});
  }
  function excludesAll(raw:unknown){
    const filter=readFilter(raw);return filter.kind==='list'&&!filter.blacklist&&!filter.items.length&&!filter.note;
  }
  for(const b of bp.blocks){
    if(isLockablePassage(state(b).name)&&locked(b))blocked.add(b);
    if(!isFilteredPassage(state(b).name))continue;
    if(excludesAll(plain(b.nbt)?.Filter))blocked.add(b);
  }
  function join(from:Block|undefined,to:Block|undefined,directed=true,requiresRotation=false){
    if(from&&to)scan?.record({kind:'join',from:from.pos,to:to.pos,directed,requiresRotation});
    // Belts, chutes, funnels and arms carried by an assembled structure stop working; only a docked interface crosses its edge.
    if(from&&to&&(moving.has(from)||moving.has(to))&&!(state(from).name===psi&&state(to).name===psi))return;
    if(!from||!to||from===to||unavailableCrafter(from)||unavailableCrafter(to)||carriedStorage.has(from)||carriedStorage.has(to)||blocked.has(from)||blocked.has(to))return;
    const a=from.pos.join(','),b=to.pos.join(','),key=a<b?a+'/'+b:b+'/'+a;
    const previous=edges.get(key);
    if(previous){if(!requiresRotation)previous.requiresRotation=false;if(!directed||previous.from!==from)previous.directed=false;return previous;}
    const edge:TransportEdge=requiresRotation?{from,to,directed,requiresRotation}:{from,to,directed};
    edges.set(key,edge);share(from,to);
    return edge;
  }
  const drainFunnels=new Map<Block,Block>();
  for(const b of bp.blocks){
    const s=state(b),p=s.properties,face=directions[p.facing],id=s.name;
    // Cache port decisions only. Group membership, moving parts, tunnel anchors and
    // long-range package paths are reconciled against the current scene each time.
    if(scan){
      scan.stop();
      if(belt(s)||chute(s)||processingSaw(s)||isFunnel(id)||id===crusher||id==='create:basin'||
        id==='create:mechanical_arm'||id==='create:weighted_ejector'||id==='minecraft:hopper'||
        id==='minecraft:crafter'||id==='minecraft:dropper'||id==='minecraft:dispenser'){
        const prior=scan.start(b);
        if(prior){
          for(const action of prior){
            const from=lookup(action.from)!;
            if(action.kind==='exit')markExit(from,action.side);
            else if(action.kind==='drain')drainFunnels.set(from,lookup(action.to)!);
            else join(from,lookup(action.to),action.directed,action.requiresRotation);
          }
          continue;
        }
      }
    }
    const below=at(b,directions.down),above=at(b,directions.up);
    if(isVault(id)){
      const root=multiblockRoot(world,b);
      if(root&&root!==b)share(b,root);
    }
    if(/^minecraft:(?:trapped_)?chest$/.test(id)&&face&&['left','right'].includes(p.type)){
      const side=p.type==='left'?[ -face[2],0,face[0] ]:[face[2],0,-face[0]];
      const half=at(b,side);
      if(half&&state(half).name===id&&state(half).properties.facing===p.facing&&state(half).properties.type===(p.type==='left'?'right':'left'))share(b,half);
    }
    if(id===accessPort){
      const side=p.target==='floor'?'down':p.target==='ceiling'?'up':p.facing,target=directions[side]&&at(b,directions[side]);
      if(target&&p.attached!=='false'&&!locked(b)&&inventory(state(target))&&state(target).name!==accessPort)share(b,target);
    }
    if(id===psi||id===drain||packager(id)||shipping(id)||tunnel(id)||id==='create:chain_conveyor'||id==='create:item_hatch')peers(b);
    if(id==='minecraft:dropper'||id==='minecraft:dispenser'||id==='minecraft:crafter'){
      if(unavailableCrafter(b))continue;
      // Crafter orientation is front_top, including vertical outputs.
      const front=id==='minecraft:crafter'?p.orientation?.split('_')[0]:p.facing;
      const step=directions[front];if(!step)continue;
      const other=at(b,step);
      const receiver=other&&storageReceiver(state(other));
      if(id!=='minecraft:dispenser'&&receiver&&!unavailableCrafter(other))join(b,other);
      else markExit(b,front);
    }else if(packager(id)&&face){
      const back=at(b,directions[opposite[p.facing]]);
      if(back&&inventory(state(back))&&state(back).name!==psi)join(b,back,false);
    }else if(id===psi&&face){
      const structure=moving.get(b);
      if(structure){
        // Docking is a possible transfer. Being carried together is not a physical route.
        for(let distance=1;distance<=3;distance++){
          const station=at(b,face.map(x=>x*distance));
          if(!station||state(station).name.endsWith(':air'))continue;
          if(distance>=2&&state(station).name===psi&&state(station).properties.facing===opposite[p.facing]&&!moving.has(station)&&!locked(station))join(b,station,false);
          break;
        }
      }
    }else if(id===crusher&&face){
      const paths=crusherPaths.get(b)??[];
      for(const side of paths){
        const d=directions[side],target=at(b,[d[0],-1,d[2]]),accepts=directInput(target,side);
        if(accepts)join(b,target,true,paths.length>1);
        else if(accepts===undefined)markExit(b,side);
      }
    }else if(processingSaw(s)){
      // SawBlockEntity.getItemMovementVec: the blade carries items across its shaft.
      const positive=p.axis_along_first==='true'?'north':'east';
      if(speeds.get(b)===0)continue; // Confirmed stop, distinct from an idle saved blueprint.
      const rpm=speeds.get(b)??plain(b.nbt)?.Speed;
      const knownRotation=Number.isFinite(rpm)&&rpm!==0;
      const outlets=knownRotation?[rpm>0?positive:opposite[positive]]:[positive,opposite[positive]];
      for(const side of outlets){
        const funnel=above&&state(above);
        if(above&&funnel&&isBeltFunnel(funnel.name)
          &&funnel.properties.shape==='pulling'&&funnel.properties.facing===opposite[side]){
          // tryExportingToBeltFunnel: the funnel faces the items coming at it.
          join(b,above,true,!knownRotation);
          continue;
        }
        const next=at(b,directions[side]);
        const accepts=directInput(next,side);
        if(accepts!==undefined){
          if(accepts)join(b,next,true,!knownRotation);
          continue;
        }
        markExit(b,side);
      }
    }else if(id==='create:mechanical_crafter'){
      const step=crafterTarget(s),next=at(b,step);
      const root=multiblockRoot(world,b);
      if(root&&root!==b)share(b,root);
      if(open(next))markExit(b,p.facing);
      else if(next){
        const other=state(next);
        if(other.name===id){
          if(other.properties.facing===p.facing&&!crafterTarget(other).every((v,i)=>v===-step[i]))join(b,next);
        }else if(inventory(other)||belt(other))join(b,next);
      }
    }else if(id==='create:item_hatch'&&face){
      const target=at(b,face);
      if(target&&inventory(state(target))&&!excludesAll(plain(b.nbt)?.Filter))join(b,target);
    }else if(id==='create:package_frogport'){
      if(below&&inventory(state(below)))join(b,below,false);
      const target=frogTarget(b,world);
      if(target.reach?.status==='valid'&&target.point){
        const edge=join(b,target.block,false);
        if(edge){
          // Network membership belongs to the wheel. The package handoff happens
          // at the saved position on its loop or chain span.
          if(edge.to===target.block)edge.toPoint=target.point.toArray();
          else edge.fromPoint=target.point.toArray();
        }
      }
    }else if(tunnel(id)&&below&&belt(state(below))){
      if(speeds.get(below)===0)continue;
      share(b,below);
      // A tunnel owns the route, but the side port is on the belt's transport line.
      const branch=(target:Block,targetBelt?:Block,uncertain=false)=>{
        const edge=join(b,target,!targetBelt,uncertain);
        if(!edge)return;
        if(edge.from===b){edge.fromAnchor=below;edge.toAnchor=targetBelt;}
        else {edge.toAnchor=below;edge.fromAnchor=targetBelt;}
      };
      const n=plain(b.nbt)??{},filters=sidedFilters(n);
      const dirs=['north','south','west','east'];
      const axisX=p.axis==='x';
      for(const [i,side] of dirs.entries()){
        if((i>=2)===axisX)continue;
        const left=axisX?'south':'west';
        const adjacent=at(b,directions[side]);
        if(id==='create:brass_tunnel'&&adjacent&&state(adjacent).name===id&&state(adjacent).properties.axis===p.axis){
          const neighbor=plain(adjacent.nbt)??{};
          const adjacentBelt=at(below,directions[side]);
          if(Array.isArray(n.Flaps)&&n.Flaps.length&&Array.isArray(neighbor.Flaps)&&neighbor.Flaps.length){
            if(adjacentBelt&&belt(state(adjacentBelt)))branch(adjacent,adjacentBelt);
            else join(b,adjacent,false);
          }
        }
        const next=at(below,directions[side]);
        if(!next)continue;
        const openings=id==='create:andesite_tunnel'?n.Flaps:(n.Sides??n.Flaps);
        const hasPort=Array.isArray(openings)?openings.includes(i+2):(p.shape==='cross'||p.shape===(side===left?'t_left':'t_right'));
        if(!hasPort||filters.some(f=>f.side===side&&excludesAll(f.data.Filter)))continue;
        if(!directInput(next,side))continue;
        if(belt(state(next))){
          const motion=beltMotion(state(next),next,speeds);
          branch(next,undefined,!motion&&['start','end'].includes(state(next).properties.part)&&
            (state(next).properties.part==='end'?state(next).properties.facing:opposite[state(next).properties.facing])===opposite[side]);
        }else branch(next,undefined,(crusherPaths.get(next)?.length??0)>1);
      }
    }else if(belt(s)&&face){
      if(speeds.get(b)===0)continue;
      const dy=p.slope==='upward'?1:p.slope==='downward'?-1:0;
      const next=at(b,[face[0],dy,face[2]]);
      if(next&&belt(state(next))&&speeds.get(next)!==0){
        const q=state(next).properties;
        const sameRun=q.facing===p.facing&&q.slope===p.slope&&p.part!=='end'&&q.part!=='start';
        if(sameRun){
          const motion=beltMotion(s,b,speeds)??beltMotion(state(next),next,speeds);
          const reverse=opposite[p.facing];
          const forward=motion!==reverse&&!intercepted(b,p.facing);
          const backward=motion!==p.facing&&!intercepted(next,reverse);
          if(forward)join(b,next,!backward);
          else if(backward)join(next,b);
        }
      }
    }else if(s.name==='create:basin'&&face&&face[1]===0){
      const side=at(b,face),out=at(b,[face[0],-1,face[2]]);
      if(out && outletClear(side?state(side):undefined,p.facing)&&directInput(out,p.facing))join(b,out);
    }else if(chute(s)){
      const slanted=face&&p.facing!=='down';
      const outlet=slanted?at(b,[-face[0],-1,-face[2]]):below;
      const route=(source:Block,target:Block)=>{
        const direction=flow.get(b);
        if(direction===1)join(target,source);else join(source,target,direction===-1);
      };
      const motion=flow.get(b)??0;
      // ChuteBlockEntity: an item leaving at the bottom falls unless the block below holds it up; a collecting funnel takes it.
      const catches=below&&isPlainFunnel(state(below).name)&&state(below).properties.extracting!=='true'&&state(below).properties.facing!=='down';
      if(motion<=0&&!slanted){
        if(catches)join(b,below);
        else if(open(below)||below&&!below.nbt&&!transfer(state(below))&&solid(bp.palette[below.state],'up')===false)markExit(b,'down');
      }
      if(motion>=0&&open(above)){
        const upperBranch=['north','south','east','west'].some(side=>{
          const delta=directions[side],input=at(b,[delta[0],1,delta[2]]);
          return input&&chute(state(input))&&state(input).properties.facing===side;
        });
        if(!upperBranch)markExit(b,'up');
      }
      if(outlet&&(slanted?chute(state(outlet)):transfer(state(outlet))&&!chute(state(outlet))))route(b,outlet);
      if(!slanted&&below&&chute(state(below)))route(b,below);
      if(above&&(inventory(state(above))||belt(state(above)))){
        // The upright saw ejects along its blade. An underlying chute cannot pull its output.
        if(processingSaw(state(above))||state(above).name===crusher){
          if(motion>=0&&directInput(above,'up'))join(b,above);
        }else route(above,b);
      }
    }else if(s.name==='minecraft:hopper'){
      if(locked(b))continue; // Neighbours can still insert into or extract from this inventory.
      const out=face&&at(b,face);
      if(out&&transfer(state(out)))join(b,out);
      if(above&&inventory(state(above)))join(above,b);
    }else if(isFunnel(s.name)&&face){
      const storage=at(b,directions[opposite[p.facing]]);
      const onBelt=s.name.includes('_belt_');
      // An ejector hands only to the funnel behind its throw.
      const onEjector=below&&state(below).name==='create:weighted_ejector'&&(p.shape==='pushing'||p.facing===opposite[state(below).properties.facing]);
      const surface=below&& (belt(state(below))||onEjector||(processingSaw(state(below))&&p.shape==='pushing')||[drain,'create:depot','create:track_station'].includes(state(below).name))?below:undefined;
      const back=storage&&transfer(state(storage))?storage:undefined;
      const motion=surface&&belt(state(surface))?beltMotion(state(surface),surface,speeds):undefined;
      const out=onBelt?(p.shape==='pushing'?true:p.shape==='pulling'?false:motion?motion===p.facing:undefined):p.extracting==='true';
      if(!onBelt&&out){
        // Normal extracting funnels spawn the stack at their mouth, even beside a container.
        join(back,b);if(back)markExit(b,p.facing);continue;
      }
      if(out===false){
        // A drain hands over along the way its items roll: decided once the rolls are known.
        if(surface&&state(surface).name===drain){
          scan?.record({kind:'drain',from:surface.pos,to:b.pos});
          drainFunnels.set(surface,b);
        }else join(surface,b);
        join(b,back);
      }
      else {join(back,b,out===true);join(b,surface,out===true);}
    }else if(s.name==='create:mechanical_arm'||s.name==='create:weighted_ejector'||id==='create:chain_conveyor'){
      const n=plain(b.nbt)??{},reader=targetReader(s,n);
      for(const target of reader?.(s,n)??[]){
        if(!target.offset||(target.kind==='launch'||s.name==='create:mechanical_arm')&&locked(b))continue;
        const other=at(b,target.offset);
        if(target.kind==='launch'&&!directInput(other,'up')){
          markExit(b,target.offset[0]===0&&target.offset[2]===0?'up':p.facing);continue;
        }
        if(!other||state(other).name.endsWith(':air'))continue;
        if(target.kind==='chain'&&state(other).name===id)join(b,other,false);
        if(target.kind==='take')join(other,b);
        if(target.kind==='deposit'||target.kind==='launch')join(b,other);
      }
    }
  }
  scan?.stop();
  // Follow horizontal entries straight across drains. An adjacent drain alone does not decide a turn.
  const visited=new Set<string>(),rolled=new Set<Block>();
  function roll(start:Block,dir:number[]){
    let current=start;
    while(state(current).name===drain){
      const key=current.pos.join(',')+'/'+dir.join(',');
      if(visited.has(key))return;
      visited.add(key);rolled.add(current);
      const next=at(current,dir);
      const side=dir[0]>0?'east':dir[0]<0?'west':dir[2]>0?'south':'north';
      // ItemDrainBlockEntity: the funnel facing the items comes before whatever is ahead.
      const funnel=drainFunnels.get(current);
      if(funnel&&state(funnel).properties.facing===opposite[side]){join(current,funnel);return;}
      if(dropsTowards(next,side)){markExit(current,side);return;}
      if(!next||!directInput(next,side))return;
      join(current,next);current=next;
    }
  }
  for(const b of bp.blocks){
    const s=state(b),p=s.properties;
    if(!belt(s)||speeds.get(b)===0||!['start','end'].includes(p.part))continue;
    const side=p.part==='end'?p.facing:opposite[p.facing],dir=directions[side];if(!dir)continue;
    const next=at(b,dir),motion=beltMotion(s,b,speeds);
    if((motion&&side!==motion)||intercepted(b,side))continue;
    const upper=at(b,directions.up);
    if(upper&&state(upper).name==='create:brass_tunnel'&&sidedFilters(plain(upper.nbt)??{}).some(f=>f.side===side&&excludesAll(f.data.Filter)))continue;
    if(dropsTowards(next,side))markExit(b,side);
    else if(next&&directInput(next,side)){
      join(b,next,true,!motion&&belt(state(next)));
    }
  }
  for(const e of [...edges.values()]){
    for(const [a,b] of e.directed?[[e.from,e.to]]:[[e.from,e.to],[e.to,e.from]]){
      const dx=b.pos[0]-a.pos[0],dz=b.pos[2]-a.pos[2];
      if(state(b).name!==drain)continue;
      if(Math.abs(dx)+Math.abs(dz)===1)roll(b,[dx,0,dz]);
      else if(a.pos[1]===b.pos[1]+1&&isBeltFunnel(state(a).name)){
        const dir=directions[state(a).properties.facing];
        if(dir&&dir[1]===0)roll(b,dir);
      }
    }
  }
  // Nothing known to roll there (filled by hand or from outside): any way is possible.
  for(const [b,funnel] of drainFunnels)if(!rolled.has(b))join(b,funnel);
  const byBlock=new Map<Block,number>(),groups:TransportEdge[][]=[];
  // Start only at actual transfer edges. Shared inventory expands an attached route.
  const starts=new Set([...mobilePorts,...exits.keys()]);
  for(const {from} of edges.values())starts.add(from);
  for(const start of starts){
    if(byBlock.has(start))continue;
    const index=groups.length,queue=[start];groups.push([]);byBlock.set(start,index);
    for(let i=0;i<queue.length;i++)for(const b of neighbors.get(queue[i])??[]){
      if(!byBlock.has(b)){byBlock.set(b,index);queue.push(b);}
    }
  }
  for(const edge of edges.values())groups[byBlock.get(edge.from)!].push(edge);
  const byRoot=new Map<Block,TransportContainer>(),containers=new Map<Block,TransportContainer>();
  for(const b of byBlock.keys()){
    if(!isVault(state(b).name))continue;
    const root=multiblockRoot(world,b);
    if(!root)continue;
    let container=byRoot.get(root);
    if(!container)byRoot.set(root,container={members:[],size:[0,0,0],inputs:0,outputs:0,both:0,unknown:0});
    container.members.push(b);containers.set(b,container);
    for(let i=0;i<3;i++)container.size[i]=Math.max(container.size[i],b.pos[i]-root.pos[i]+1);
  }
  for(const e of edges.values()){
    for(const receiver of [true,false]){
      const inside=receiver?e.to:e.from,other=receiver?e.from:e.to,c=containers.get(inside);
      if(!c||containers.get(other)===c)continue;
      if(e.directed){if(receiver)c.inputs++;else c.outputs++;}
      else if(packager(state(other).name)||shipping(state(other).name)){c.both++;e.storageBothWays=true;}
      else c.unknown++;
    }
  }
  const incident=new Map<Block,TransportEdge[]>();
  for(const edge of edges.values())for(const block of [edge.from,edge.to]){
    const list=incident.get(block);
    if(list)list.push(edge);else incident.set(block,[edge]);
  }
  const boundaries=new Set([...byBlock.keys()].filter(block=>
    isStorageBlock(state(block).name)||[addonStorage,accessPort,psi].includes(state(block).name)));
  const cargo=cargoKinds([...edges.values()],byBlock.keys(),neighbors,exits,state,isPackageId);
  // Wheels belong to the route of their controller without joining routes: one wheel can serve two controllers.
  const controllersOf=new Map<Block,Block[]>();
  for(const [gap,wheels] of wheelsOf){
    const index=byBlock.get(gap);if(index===undefined)continue;
    for(const wheel of wheels){
      const list=controllersOf.get(wheel);if(list)list.push(gap);else controllersOf.set(wheel,[gap]);
      if(!byBlock.has(wheel))byBlock.set(wheel,index);
      cargo.blocks.set(wheel,(cargo.blocks.get(wheel)??0)|cargo.blocks.get(gap)!);
    }
  }
  // A fixed operator works on the item in place. It follows its work surface
  // for picking and highlighting, without adding a transport edge or a transfer.
  const operatorsOf=new Map<Block,Block[]>();
  for(const station of stationIndex(bp).stations){
    const {head,parts,target}=station, surface=parts[1];
    if(!surface||target==='world'||station.problem||moving.has(head)||moving.has(surface)||byBlock.has(head))continue;
    const index=byBlock.get(surface);
    if(index===undefined||!(cargo.blocks.get(surface)!&ITEMS))continue;
    const list=operatorsOf.get(surface);
    if(list)list.push(head);else operatorsOf.set(surface,[head]);
    controllersOf.set(head,[surface]);
    byBlock.set(head,index);
    cargo.blocks.set(head,ITEMS);
  }
  return {cargo,wheelsOf,operatorsOf,controllersOf,sharedInventories,byBlock,groups,exits,containers,neighbors,incident,boundaries,ports:new Set(mobilePorts),storageGroups:[...byRoot.values()].filter(c=>c.members.length>1)};
}

// Blocks of a shared store expose a single set of input and output ports.
export function inventoryParts(graph: ReturnType<typeof transportRoutes>, block:Block) {
  const parts=new Set(graph.containers.get(block)?.members??[block]);
  for(const part of parts)for(const next of graph.neighbors.get(part)??[]){
    if(parts.has(next)||!graph.boundaries.has(next)||(graph.incident.get(part)??[]).some(e=>e.from===next||e.to===next))continue;
    parts.add(next);
  }
  return parts;
}

// Follow incoming and outgoing flow separately. Switching direction at a merge would
// incorrectly include a parallel feed. A shared inventory exposes all its ports only
// when it is the starting inventory.
export function localTransportRoute(graph:ReturnType<typeof transportRoutes>,selected:Block){
  const members=new Set<Block>(),edges=new Set<TransportEdge>();
  const peers=(block:Block)=>graph.neighbors.get(block)??[];
  const ports=(block:Block)=>graph.incident.get(block)??[];
  const starts=new Set(graph.boundaries.has(selected)?inventoryParts(graph,selected):graph.controllersOf.get(selected)??[selected]);
  for(const forward of [true,false]){
    const seen=new Set(starts),queue=[...starts],came=new Set<TransportEdge>();
    for(const block of queue){
      members.add(block);
      if(!starts.has(block)&&graph.boundaries.has(block)){
        const parts=inventoryParts(graph,block);
        for(const part of parts)members.add(part);
        // A buffer with one way on (or, looking back, one way in) leaves no doubt where the items go: the route continues.
        // A stretch of unknown direction counts as a way on unless the route came in through it.
        const onward=[...parts].flatMap(ports).filter(e=>(!parts.has(e.from)||!parts.has(e.to))&&!came.has(e)
          &&(!e.directed||parts.has(forward?e.from:e.to)));
        if(graph.ports.has(block)||onward.length!==1)continue;
        edges.add(onward[0]);const next=parts.has(onward[0].from)?onward[0].to:onward[0].from;
        if(!seen.has(next)){seen.add(next);queue.push(next);}
        continue;
      }
      const visit=(next:Block)=>{if(!seen.has(next)){seen.add(next);queue.push(next);}};
      const linked=new Set<Block>();
      for(const edge of ports(block)){
        const next=edge.from===block?edge.to:edge.from;
        linked.add(next);
        if(edge.directed&&(edge.from===block)!==forward)continue;
        edges.add(edge);came.add(edge);visit(next);
      }
      for(const next of peers(block))if(!linked.has(next))visit(next);
    }
  }
  for(const b of [...members]){
    for(const wheel of graph.wheelsOf.get(b)??[])members.add(wheel);
    for(const head of graph.operatorsOf.get(b)??[])members.add(head);
  }
  return {members,edges};
}
