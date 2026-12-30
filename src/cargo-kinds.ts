// What each stretch of an item route can carry: loose items, packages, or both. Blueprints do not hold the goods in
// transit, so this follows what can enter a route: packages come from packagers, frogports, postboxes and chains.
import {isFilteredPassage,isFunnel,isPostbox} from './block-families.ts';
import type {Block,State} from './blueprint.ts';
import type {TransportEdge} from './transport-routes.ts';
import {readFilter,type SavedFilter} from './machine-config.ts';
import {sidedFilters} from './machine-filter-slots.ts';
import {savedPackages} from './logistics-data.ts';
import {directions,opposite} from './neighborhood.ts';
import {plain} from './nbt.ts';

import {defaultPackageId} from './package-tags.ts';

export const ITEMS=1,PACKAGES=2,MIXED=3;

/** What a filter lets through. */
export function filterCargo(f:SavedFilter,isPackageId=defaultPackageId):number{
  if(f.kind==='package')return PACKAGES;
  if(f.kind==='item')return isPackageId(f.items[0].id)?PACKAGES:ITEMS;
  if(f.kind==='list'&&!f.blacklist&&!f.note&&f.items.length)
    return f.items.reduce((sum,i)=>sum|(i.nested?filterCargo(i.nested,isPackageId):isPackageId(i.id)?PACKAGES:ITEMS),0);
  return MIXED;
}
const packager='create:packager',repackager='create:repackager';
// PackagePortAutomationInventoryWrapper, RepackagerBlockEntity and ChainConveyorBlockEntity take nothing but packages.
const packagesOnly=(id:string)=>id==='create:package_frogport'||id===repackager||id==='create:chain_conveyor'||isPostbox(id);
// Packages cannot enter shulker boxes (canFitInsideContainerItems) or a millstone (recipe inputs only).
const itemsOnly=(id:string)=>id==='create:millstone'||/^minecraft:(?:\w+_)?shulker_box$/.test(id);
// These give out recipe results, whatever was put in; SawBlockEntity.applyRecipe cuts packages open.
const makesItems=(id:string)=>id==='create:mechanical_saw'||id==='create:millstone'||id==='create:basin'||id==='create:mechanical_crafter'||id==='minecraft:crafter';
const passage=(id:string)=>isFunnel(id)||id==='create:belt'||/(?:chute|_tunnel)$/.test(id);

export interface CargoKinds {edges:Map<TransportEdge,number>;blocks:Map<Block,number>;exits:Map<Block,number>}
export function cargoKinds(edges:TransportEdge[],blocks:Iterable<Block>,neighbors:ReadonlyMap<Block,ReadonlySet<Block>>,exits:ReadonlyMap<Block,unknown>,state:(b:Block)=>State,isPackageId=defaultPackageId):CargoKinds{
  const all=[...blocks],id=(b:Block)=>state(b).name;
  // Blocks that share one inventory or one belt (no transfer between them) hold the same goods.
  const unit=new Map<Block,Block>();
  const linked=new Map<Block,Set<Block>>(),incident=new Map<Block,TransportEdge[]>();
  for(const e of edges)for(const [a,b] of [[e.from,e.to],[e.to,e.from]]){
    let s=linked.get(a);if(!s)linked.set(a,s=new Set());s.add(b);
    const list=incident.get(a);if(list)list.push(e);else incident.set(a,[e]);
  }
  const members=new Map<Block,Block[]>();
  for(const start of all){
    if(unit.has(start))continue;
    const part=[start];unit.set(start,start);
    for(const b of part)for(const n of neighbors.get(b)??[])if(!unit.has(n)&&!linked.get(b)?.has(n)){unit.set(n,start);part.push(n);}
    members.set(start,part);
  }
  const u=(b:Block)=>unit.get(b)??b;
  /** The inventory behind a packager: goods there are loose, everything else about it is packages. */
  const behind=(p:Block,other:Block)=>{
    const back=directions[opposite[state(p).properties.facing]];
    return !!back&&back.every((v,i)=>p.pos[i]+v===other.pos[i]);
  };
  const unpacks=(e:TransportEdge)=>id(e.from)===packager&&behind(e.from,e.to)?e.from:id(e.to)===packager&&behind(e.to,e.from)?e.to:undefined;
  const filters=new Map<Block,number>();
  for(const b of all)if(isFilteredPassage(id(b)))filters.set(b,filterCargo(readFilter(plain(b.nbt)?.Filter),isPackageId));
  function mask(e:TransportEdge){
    if(unpacks(e))return MIXED;
    let m=MIXED;
    for(const b of [e.from,e.to]){
      if(packagesOnly(id(b))||id(b)===packager)m&=PACKAGES;
      if(itemsOnly(id(b)))m&=ITEMS;
      m&=filters.get(b)??MIXED;
    }
    // A brass tunnel's filters sit on the sides goods leave by.
    for(const [b,to] of e.directed?[[e.from,e.to]]:[[e.from,e.to],[e.to,e.from]])if(id(b)==='create:brass_tunnel'){
      const dx=to.pos[0]-b.pos[0],dz=to.pos[2]-b.pos[2],side=dx>0?'east':dx<0?'west':dz>0?'south':dz<0?'north':'';
      for(const f of sidedFilters(plain(b.nbt)??{}))if(f.side===side)m&=filterCargo(readFilter(f.data.Filter),isPackageId);
    }
    return m;
  }
  const masks=new Map(edges.map(e=>[e,mask(e)] as const));
  // Inserting funnels and arms test the target first, so they take only what it accepts.
  for(const b of all)if(isFunnel(id(b))||id(b)==='create:mechanical_arm'){
    const own=incident.get(b)??[],out=own.filter(e=>e.directed&&e.from===b);
    if(!out.length)continue;
    const accepted=out.reduce((m,e)=>m|masks.get(e)!,0);
    for(const e of own)if(e.directed&&e.to===b)masks.set(e,masks.get(e)!&accepted);
  }
  const bits=new Map<Block,number>();
  const has=(b:Block)=>bits.get(u(b))??0;
  const queue:Block[]=[];
  const add=(b:Block,m:number)=>{const k=u(b),old=bits.get(k)??0;if((old|m)!==old){bits.set(k,old|m);queue.push(k);}};
  /** What b can send along e. */
  function sent(b:Block,e:TransportEdge){
    const p=unpacks(e);
    if(p===b)return arrived.has(b)?ITEMS:0;
    if(p)return 0;
    const own=id(b)===packager||packagesOnly(id(b))?PACKAGES:makesItems(id(b))?ITEMS:has(b);
    return own&masks.get(e)!;
  }
  // Packagers that packages reach, so they also unpack into the inventory behind them.
  const arrived=new Set<Block>();
  function spread(){
    while(queue.length){
      const k=queue.pop()!;
      for(const b of members.get(k)??[k])for(const e of incident.get(b)??[])for(const [a,c] of [[e.from,e.to],[e.to,e.from]]){
        if(a!==b||e.directed&&a!==e.from)continue;
        const m=sent(a,e);if(!m)continue;
        if(id(c)===packager&&!arrived.has(c)){arrived.add(c);queue.push(u(c));}
        add(c,m);
      }
    }
  }
  for(const b of all){
    if(id(b)===packager||packagesOnly(id(b)))add(b,PACKAGES);
    else if(makesItems(id(b)))add(b,ITEMS);
    else if(b.nbt&&!passage(id(b))&&savedPackages(b,isPackageId).packages.some(p=>!p.path.includes('Filter')))add(b,PACKAGES);
  }
  spread();
  // Whatever nothing feeds here is stocked from outside the blueprint: loose items, unless packages were found above.
  const fed=new Set<Block>();for(const e of edges)if(e.directed)fed.add(u(e.to));
  // An empty stretch (a belt's first cell, a line from outside) is no source of its own: it takes the kind of the line it joins.
  const empty=()=>[...members.keys()].filter(k=>!bits.get(k));
  for(const k of empty())if(!fed.has(k)&&members.get(k)!.some(b=>!passage(id(b))))add(k,ITEMS);
  spread();
  for(let changed=true;changed;){
    changed=false;
    for(const k of empty()){
      let m=0;
      for(const b of members.get(k)!)for(const e of incident.get(b)??[])if(!e.directed||e.from===b)m|=has(e.from===b?e.to:e.from)&masks.get(e)!;
      if(m){bits.set(k,m);changed=true;}
    }
  }
  for(const k of empty())bits.set(k,ITEMS);
  const result:CargoKinds={edges:new Map(),blocks:new Map(),exits:new Map()};
  const mark=(b:Block,m:number)=>result.blocks.set(b,(result.blocks.get(b)??0)|m);
  for(const e of edges){
    const p=unpacks(e);
    const m=p?has(p===e.from?e.to:e.from)||ITEMS:sent(e.from,e)|(e.directed?0:sent(e.to,e));
    const shown=m||(masks.get(e)===PACKAGES?PACKAGES:ITEMS);
    result.edges.set(e,shown);mark(e.from,shown);mark(e.to,shown);
  }
  for(const b of exits.keys()){
    const m=filters.get(b)??MIXED,kind=makesItems(id(b))?ITEMS:(has(b)&m)||(m===PACKAGES?PACKAGES:ITEMS);
    result.exits.set(b,kind);mark(b,kind);
  }
  for(const b of all)if(!result.blocks.has(b))result.blocks.set(b,has(b)||ITEMS);
  return result;
}
