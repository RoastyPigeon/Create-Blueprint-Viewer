import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Block,Blueprint,State} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';
import {localTransportRoute,transportRoutes} from '../src/transport-routes.ts';
import {ITEMS,MIXED,PACKAGES,filterCargo} from '../src/cargo-kinds.ts';
import {KineticOverlay} from '../src/kinetic-overlay.ts';
import {BlockIndex} from '../src/block-index.ts';
import {Ray,Vector3} from 'three';
import {solidSide} from '../src/solid-sides.ts';
import {readFilter} from '../src/machine-config.ts';

const str=(value:string)=>({type:8,value}) as Tag;
const item=(id:string)=>({type:10,value:{id:str(id),count:{type:3,value:1}}}) as Tag;
function scene(){
  const bp={name:'包裹测试',size:[40,20,20],entities:0,warnings:[],palette:[] as State[],blocks:[] as Block[]} as Blueprint;
  const add=(pos:Block['pos'],name:string,properties:Record<string,string>={},nbt?:Record<string,Tag>)=>{
    const b={pos,state:bp.palette.push({name:name.includes(':')?name:'create:'+name,properties})-1,...(nbt?{nbt:{type:10,value:nbt} as Tag}:{})} as Block;bp.blocks.push(b);return b;
  };
  const belt=(x:number,n:number,y=1,z=1)=>Array.from({length:n},(_,i)=>add([x+i,y,z],'belt',{facing:'east',slope:'horizontal',part:i===0?'start':i===n-1?'end':'middle'},{Speed:{type:5,value:-32} as Tag}));
  const kinds=()=>{const g=transportRoutes(bp);return {g,edge:(a:Block,b:Block)=>{const e=g.groups.flat().find(e=>e.from===a&&e.to===b||e.from===b&&e.to===a);return e&&g.cargo.edges.get(e);},of:(b:Block)=>g.cargo.blocks.get(b)};};
  return {bp,add,belt,kinds};
}
// Vault behind a packager; a belt funnel takes its packages onto the belt.
function sender(s:ReturnType<typeof scene>,x=1){
  const line=s.belt(x,6),pulled=s.add([x,2,1],'andesite_belt_funnel',{facing:'east',shape:'pushing'});
  const packager=s.add([x-1,2,1],'packager',{facing:'up',powered:'false'}),store=s.add([x-1,1,1],'minecraft:barrel',{facing:'up'});
  return {line,pulled,packager,store};
}

test('打包机两侧同一张网：容器一侧是散件，之后整条带子是包裹',()=>{
  const s=scene(),{line,pulled,packager,store}=sender(s),k=s.kinds();
  assert.equal(k.g.byBlock.get(store),k.g.byBlock.get(line[5]));
  assert.equal(k.edge(store,packager),ITEMS);assert.equal(k.edge(packager,pulled),PACKAGES);assert.equal(k.edge(line[2],line[3]),PACKAGES);
  assert.equal(k.of(packager),MIXED);assert.equal(k.of(line[3]),PACKAGES);
});
test('散件汇进包裹带后是混运，汇入之前不变；送进打包机的漏斗只拿包裹，拆出来是散件',()=>{
  const s=scene(),{line,pulled}=sender(s);
  const chest=s.add([3,2,0],'minecraft:barrel',{facing:'up'}),feed=s.add([3,2,1],'andesite_belt_funnel',{facing:'south',shape:'pushing'});
  const take=s.add([5,2,1],'andesite_belt_funnel',{facing:'north',shape:'pulling'}),unpack=s.add([5,2,2],'packager',{facing:'up'}),out=s.add([5,1,2],'minecraft:barrel',{facing:'up'});
  const down=s.add([5,0,2],'chute',{facing:'down'});
  const k=s.kinds();
  assert.equal(k.edge(chest,feed),ITEMS);assert.equal(k.edge(line[0],line[1]),PACKAGES);assert.equal(k.edge(line[3],line[4]),MIXED);
  assert.equal(k.edge(line[4],take),PACKAGES);assert.equal(k.edge(take,unpack),PACKAGES);assert.equal(k.edge(unpack,out),ITEMS);assert.equal(k.edge(out,down),ITEMS);
  assert.ok(pulled);
});
test('过滤器把混运分开；包裹过滤器只放包裹，物品过滤器只放散件',()=>{
  for(const [filter,kind] of [['create:package_filter',PACKAGES],['minecraft:iron_ingot',ITEMS],['create:cardboard_package_12x12',PACKAGES]] as const){
    const s=scene(),{line}=sender(s);
    s.add([3,2,0],'minecraft:barrel',{facing:'up'});s.add([3,2,1],'andesite_belt_funnel',{facing:'south',shape:'pushing'});
    const take=s.add([5,2,1],'brass_belt_funnel',{facing:'north',shape:'pulling',powered:'false'},{Filter:item(filter)}),chest=s.add([5,2,2],'minecraft:barrel',{facing:'up'});
    const k=s.kinds();assert.equal(k.edge(line[4],take),kind,filter);assert.equal(k.edge(take,chest),kind,filter);
  }
  const list=(black:boolean,...ids:string[])=>filterCargo(readFilter({id:'create:filter',count:1,components:{'create:filter_items':ids.map(id=>({item:{id,count:1}})),'create:filter_items_blacklist':black}}));
  assert.equal(list(false,'minecraft:stone','create:rare_creeper_package'),MIXED);assert.equal(list(false,'minecraft:stone'),ITEMS);assert.equal(list(true,'minecraft:stone'),MIXED);
});
test('收包裹的容器放出包裹；潜影盒收不了包裹；重新打包机两侧都是包裹',()=>{
  const s=scene(),frog=s.add([2,3,2],'package_frogport'),box=s.add([2,2,2],'minecraft:barrel',{facing:'up'}),chute=s.add([2,1,2],'chute',{facing:'down'});
  const again=s.add([8,2,2],'repackager',{facing:'up'}),pile=s.add([8,1,2],'minecraft:barrel',{facing:'up'});
  const plain=s.add([12,3,2],'minecraft:barrel',{facing:'up'}),under=s.add([12,2,2],'chute',{facing:'down'});
  const k=s.kinds();
  assert.equal(k.edge(frog,box),PACKAGES);assert.equal(k.edge(box,chute),PACKAGES);assert.equal(k.edge(again,pile),PACKAGES);assert.equal(k.edge(plain,under),ITEMS);
});
test('转向未定的带子：有包裹来源就是包裹，没有就是散件',()=>{
  const s=scene(),{line}=sender(s);for(const b of line)delete b.nbt;
  const other=s.belt(20,4);for(const b of other)delete b.nbt;
  const k=s.kinds();assert.equal(k.edge(line[2],line[3]),PACKAGES);assert.equal(k.edge(other[1],other[2]),ITEMS);
});
test('动力锯锯开包裹，出来是散件；过滤槽里的包裹不算货物；潜影盒收不了包裹',()=>{
  const s=scene(),frog=s.add([2,4,2],'package_frogport'),barrel=s.add([2,3,2],'minecraft:barrel',{facing:'up'}),chute=s.add([2,2,2],'chute',{facing:'down'});
  const saw=s.add([2,1,2],'mechanical_saw',{facing:'up',axis_along_first:'false'},{Speed:{type:5,value:32} as Tag,Filter:item('create:cardboard_package_12x12')}),depot=s.add([3,1,2],'depot');
  const lone=s.add([9,1,2],'mechanical_saw',{facing:'up',axis_along_first:'false'},{Speed:{type:5,value:32} as Tag,Filter:item('create:cardboard_package_12x12')}),next=s.add([10,1,2],'depot');
  const k=s.kinds();
  assert.equal(k.edge(frog,barrel),PACKAGES);assert.equal(k.edge(chute,saw),PACKAGES);assert.equal(k.edge(saw,depot),ITEMS);assert.equal(k.edge(lone,next),ITEMS);
  const t=scene(),source=t.add([2,3,2],'package_frogport'),box=t.add([2,2,2],'minecraft:shulker_box',{facing:'up'});void source;
  assert.equal(t.kinds().of(box),ITEMS);
});
test('带子最前面没进料的一格跟随下游，不会把包裹线变成混运',()=>{
  const s=scene(),line=s.belt(1,6);
  s.add([2,2,1],'andesite_belt_funnel',{facing:'south',shape:'pushing'});s.add([2,2,0],'packager',{facing:'up'});s.add([2,1,0],'minecraft:barrel',{facing:'up'});
  const k=s.kinds();
  assert.equal(k.edge(line[0],line[1]),PACKAGES);assert.equal(k.edge(line[3],line[4]),PACKAGES);
});
test('离开物流模式后包裹盒子不残留',()=>{
  const s=scene();sender(s);const o=new KineticOverlay(),slice={axis:1,mode:'all' as const,layer:0};
  const boxes=()=>[...o.meshes].filter(([n,m])=>n.startsWith('package-')&&m.visible&&m.count).length;
  for(const mode of ['power','redstone','dynamic','efficiency'] as const){
    o.mode='transport';o.update(s.bp,true,undefined,slice,new Set());assert.ok(boxes());
    o.mode=mode;o.update(s.bp,true,undefined,slice,new Set());assert.equal(boxes(),0,mode);
  }
});
test('粉碎轮跟着控制器进物流网：点轮子看到同一条线，两个控制器共用的轮子不并网',()=>{
  const s=scene(),wheel=(x:number)=>s.add([x,2,2],'crushing_wheel',{axis:'z'}),gap=(x:number)=>s.add([x,2,2],'crushing_wheel_controller',{facing:'down',valid:'true'});
  const a=wheel(2),g1=gap(3),b=wheel(4),g2=gap(5),c=wheel(6);
  const chests=[3,5].map(x=>{s.add([x,1,2],'chute',{facing:'down'});return s.add([x,0,2],'minecraft:barrel',{facing:'up'});});
  const {g}=s.kinds(),n=(b:Block)=>g.byBlock.get(b);
  assert.notEqual(n(g1),n(g2));assert.equal(n(a),n(g1));assert.equal(n(c),n(g2));
  const route=localTransportRoute(g,a);for(const x of [a,b,g1,chests[0]])assert.ok(route.members.has(x));assert.ok(!route.members.has(g2)&&!route.members.has(c));
  const o=new KineticOverlay(),slice={axis:1,mode:'all' as const,layer:0};o.mode='transport';
  const seen=(p?:Block)=>o.update(s.bp,true,p,slice,new Set())!;
  for(const x of [a,b,c])assert.ok(seen().has(x));
  assert.ok(seen(c).has(b)&&seen(c).has(g2)&&!seen(c).has(a));
});
test('分液池和传送带末端：前面没有实心侧面就弹出，有就堵住',()=>{
  const exits=(name:string,properties:Record<string,string>={})=>{
    const s=scene(),drain=s.add([5,1,5],'item_drain');
    s.add([5,2,5],'brass_belt_funnel',{facing:'south',shape:'pushing',powered:'false'});s.add([5,2,4],'minecraft:barrel',{facing:'up'});
    s.add([5,1,6],name,properties);
    const line=s.belt(10,3,1,5);s.add([13,1,5],name,properties);s.add([9,1,5],'minecraft:stone');
    const {g}=s.kinds();return [g.exits.get(drain)?.has('south')??false,g.exits.get(line[2])?.has('east')??false];
  };
  for(const n of ['minecraft:cauldron','minecraft:chest','minecraft:soul_sand','create:shaft','minecraft:oak_leaves'])assert.deepEqual(exits(n),[true,true],n);
  for(const n of ['minecraft:stone','minecraft:glass','create:item_vault','create:andesite_casing'])assert.deepEqual(exits(n),[false,false],n);
  assert.deepEqual(exits('create:depot'),[false,false]);
  assert.equal(solidSide({name:'minecraft:oak_stairs',properties:{facing:'south',half:'bottom',shape:'straight'}},'south'),true);
  assert.equal(solidSide({name:'minecraft:oak_stairs',properties:{facing:'south',half:'bottom',shape:'straight'}},'north'),false);
  assert.equal(solidSide({name:'addon:thing',properties:{}},'north'),undefined);
  assert.equal(solidSide({name:'addon:thing',properties:{}},'north',()=>[[0,0,0,.5,1,1],[.5,0,0,1,1,1]]),true);
  assert.equal(solidSide({name:'addon:thing',properties:{}},'north',()=>[[0,.2,0,1,1,1]]),false);
});
test('锯上方的漏斗迎着物品来的方向才收；背着的不收，物品走到前面',()=>{
  for(const facing of ['north','south'])for(const speed of [-32,32,0]){
    const s=scene(),saw=s.add([5,1,5],'mechanical_saw',{facing:'up',axis_along_first:'true'},{Speed:{type:5,value:speed} as Tag});
    const funnel=s.add([5,2,5],'andesite_belt_funnel',{facing,shape:'pulling',powered:'false'}),back=s.add([5,2,facing==='north'?6:4],'minecraft:barrel',{facing:'up'});
    s.add([5,1,4],'depot');s.add([5,1,6],'depot');
    const {g}=s.kinds(),edges=g.groups.flat(),hit=edges.some(e=>e.from===saw&&e.to===funnel);
    // Above 0 the saw moves items north, so only a funnel facing south takes them.
    assert.equal(hit,speed===0||(speed>0)===(facing==='south'),facing+speed);
    assert.ok(edges.some(e=>e.from===funnel&&e.to===back));assert.ok(!g.exits.has(saw));
  }
});
test('单进单出的缓存不打断走线，两个出口就停在容器',()=>{
  const build=(second:boolean)=>{
    const s=scene(),first=s.belt(1,4),take=s.add([4,2,1],'andesite_belt_funnel',{facing:'west',shape:'pulling',powered:'false'}),box=s.add([5,2,1],'minecraft:barrel',{facing:'up'});
    const out=s.add([6,2,1],'andesite_belt_funnel',{facing:'east',shape:'pushing',powered:'false'}),next=s.belt(6,4);
    if(second)s.add([5,1,1],'chute',{facing:'down'});
    return {g:s.kinds().g,first,take,box,out,next};
  };
  const a=build(false),down=localTransportRoute(a.g,a.first[0]).members,up=localTransportRoute(a.g,a.next[3]).members;
  for(const b of [a.take,a.box,a.out,a.next[3]])assert.ok(down.has(b));
  for(const b of [a.out,a.box,a.take,a.first[0]])assert.ok(up.has(b));
  const b=build(true),stop=localTransportRoute(b.g,b.first[0]).members;
  assert.ok(stop.has(b.box)&&!stop.has(b.out));
});
test('粉碎轮控制器不能点选、不进查找；效率标记落在粉碎轮上',()=>{
  const s=scene(),a=s.add([2,2,2],'crushing_wheel',{axis:'z'}),gap=s.add([3,2,2],'crushing_wheel_controller',{facing:'down',valid:'true'}),b=s.add([4,2,2],'crushing_wheel',{axis:'z'});
  s.add([3,1,2],'chute',{facing:'down'});s.add([3,0,2],'minecraft:barrel',{facing:'up'});
  const o=new KineticOverlay(),slice={axis:1,mode:'all' as const,layer:0};
  for(const mode of ['transport','efficiency'] as const){
    o.mode=mode;o.update(s.bp,true,undefined,slice,new Set());
    assert.notEqual(o.hit(new Ray(new Vector3(3.5,2.5,-5),new Vector3(0,0,1)))?.block,gap,mode);
    assert.equal(o.hit(new Ray(new Vector3(2.5,2.5,-5),new Vector3(0,0,1)))?.block,a,mode);
  }
  assert.ok(o.efficiencyInfo.get(a)?.length);assert.deepEqual(new Set(o.efficiencyGroup(b)),new Set([a,b]));
  assert.ok(!new BlockIndex(s.bp,x=>x.name).blocks.includes(gap));
});
test('漏斗能从溜槽取、往溜槽放；附属容器按保存的物品栏认；访问口代表它贴着的容器',()=>{
  const s=scene(),edges=()=>s.kinds().g.groups.flat(),has=(a:Block,b:Block)=>edges().some(e=>e.from===a&&e.to===b);
  const line=s.belt(1,5),take=s.add([5,2,1],'andesite_belt_funnel',{facing:'west',shape:'pulling',powered:'false'}),chute=s.add([6,2,1],'chute',{facing:'down'}),barrel=s.add([6,1,1],'minecraft:barrel',{facing:'up'});
  assert.ok(has(line[4],take)&&has(take,chute)&&has(chute,barrel));
  const source=s.add([1,2,0],'chute',{facing:'down'}),push=s.add([1,2,1],'andesite_belt_funnel',{facing:'south',shape:'pushing',powered:'false'});
  assert.ok(has(source,push)&&has(push,line[0]));
  const list={type:9,value:[],listType:10} as Tag,chest=s.add([12,1,1],'quark:oak_chest',{},{Items:list}),out=s.add([12,2,1],'andesite_funnel',{facing:'up',extracting:'true'});
  assert.ok(has(chest,out));
  const plain=s.add([14,1,1],'quark:oak_planks'),none=s.add([14,2,1],'andesite_funnel',{facing:'up',extracting:'true'});
  assert.ok(!has(plain,none));
  const vault=s.add([16,1,1],'item_vault',{axis:'x'}),port=s.add([17,1,1],'create_connected:inventory_access_port',{target:'wall',facing:'west',attached:'true'}),under=s.add([17,0,1],'chute',{facing:'down'}),end=s.add([17,-1,1],'minecraft:barrel',{facing:'up'});
  s.add([16,2,1],'andesite_funnel',{facing:'up',extracting:'false'});
  assert.ok(has(port,under));assert.ok(localTransportRoute(s.kinds().g,vault).members.has(end));
});
test('溜槽底下：收集漏斗接住，非实心方块掉落，实心方块堵住；分液池先交给迎面的漏斗',()=>{
  const under=(name:string,properties:Record<string,string>={})=>{
    const s=scene(),chute=s.add([1,3,1],'chute',{facing:'down'}),below=s.add([1,2,1],name,properties);s.add([1,4,1],'minecraft:barrel',{facing:'up'});
    const {g}=s.kinds();return [g.exits.get(chute)?.has('down')??false,g.groups.flat().some(e=>e.from===chute&&e.to===below)];
  };
  assert.deepEqual(under('minecraft:oak_fence'),[true,false]);assert.deepEqual(under('minecraft:stone'),[false,false]);
  assert.deepEqual(under('andesite_funnel',{facing:'up',extracting:'false',powered:'false'}),[false,true]);
  for(const facing of ['west','east']){
    const s=scene(),line=s.belt(1,3),drain=s.add([4,1,1],'item_drain'),funnel=s.add([4,2,1],'andesite_belt_funnel',{facing,shape:'pulling',powered:'false'}),next=s.add([5,1,1],'depot');
    s.add([facing==='west'?5:3,2,1],'minecraft:barrel',{facing:'up'});
    const e=s.kinds().g.groups.flat(),to=(b:Block)=>e.some(x=>x.from===drain&&x.to===b);
    assert.ok(line.length);assert.deepEqual([to(funnel),to(next)],facing==='west'?[true,false]:[false,true],facing);
  }
});
