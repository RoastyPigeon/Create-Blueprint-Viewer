import test from 'node:test';
import assert from 'node:assert/strict';
import {redstoneGraph} from '../src/redstone-graph.ts';
import {simulateTriggers} from '../src/redstone-triggers.ts';
import {transportRoutes} from '../src/transport-routes.ts';
import type {Blueprint,Block} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';

function scene(){
  const bp:Blueprint={blocks:[],palette:[],entities:0,name:'物流工位',warnings:[],size:[32,32,32]};
  function add(pos:Block['pos'],name:string,properties:Record<string,string>={},data?:object){
    const block:Block={pos,state:bp.palette.push({name,properties})-1};
    function tag(value:any):Tag{
      if(Array.isArray(value))return {type:9,listType:3,value:value.map(tag)};
      if(typeof value==='object')return {type:10,value:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,tag(v)]))};
      return {type:3,value};
    }
    if(data)block.nbt=tag(data);
    bp.blocks.push(block);return block;
  }
  return {bp,add};
}
test('vault shares both external ports and untouched members without joining a touching second root',()=>{
  const {bp,add}=scene(),vault=(x:number,data:object)=>add([x,1,2],'create:item_vault',{axis:'x'},data);
  const first=vault(1,{Size:1,Length:3}),middle=vault(2,{Controller:[1,1,2]}),last=vault(3,{Controller:[1,1,2]}),other=vault(4,{Size:1,Length:1});
  const port=add([1,1,1],'create:packager',{facing:'north'}),hopper=add([3,0,2],'minecraft:hopper',{facing:'west'});
  const g=transportRoutes(bp),group=g.byBlock.get(port);assert.notEqual(group,undefined);
  for(const b of [first,middle,last,hopper])assert.equal(g.byBlock.get(b),group);
  assert.equal(g.byBlock.has(other),false);
  assert.equal(g.groups[group!].length,2);
});
test('push shared between slanted branches combines with pull and unknown rpm remains undirected',()=>{
  const {bp,add}=scene(),fan=add([2,0,2],'create:encased_fan',{facing:'up'});
  const low=add([2,1,2],'create:chute',{facing:'down'});
  const mid=add([2,2,2],'create:smart_chute',{facing:'down'});
  add([3,2,2],'create:chute',{facing:'east'});
  const top=add([2,3,2],'create:encased_fan',{facing:'down'});
  function connecting(speed?:number,topSpeed=0){
    const speeds=new Map([[top,topSpeed]]);if(speed!==undefined)speeds.set(fan,speed);
    return transportRoutes(bp,speeds).groups.flat().find(e=>[e.from,e.to].includes(mid)&&[e.from,e.to].includes(low))!;
  }
  assert.equal(connecting().directed,false);
  assert.equal(connecting(48).from,low);assert.equal(connecting(-48).from,mid);
  assert.equal(connecting(48,-32).from,mid);
});
test('drain line follows the incoming item through multiple pools without turning sideways',()=>{
  const {bp,add}=scene();add([1,1,1],'create:belt',{facing:'east',part:'end',slope:'horizontal'});
  const a=add([2,1,1],'create:item_drain'),b=add([3,1,1],'create:item_drain'),c=add([4,1,1],'create:depot'),side=add([2,1,2],'create:item_drain');
  const g=transportRoutes(bp);
  assert.equal(g.byBlock.get(a),g.byBlock.get(c));assert.notEqual(g.byBlock.get(a),g.byBlock.get(side));
  assert.ok(g.groups.flat().some(e=>e.from===b&&e.to===c&&e.directed));
});
test('portable storage docks only with an aligned fixed port across a clear gap',()=>{
  const {bp,add}=scene();
  const mobile=add([1,1,1],'create:portable_storage_interface',{facing:'east'});
  const stationary=add([4,1,1],'create:portable_storage_interface',{facing:'west'});
  const chest=add([1,2,1],'minecraft:barrel');
  const hopper=add([1,3,1],'minecraft:hopper',{facing:'down'});
  const structure={anchor:mobile,index:0,kind:'bearing',members:[mobile,chest],children:[]};
  const assembled=new Set([structure]);
  assert.ok(transportRoutes(bp).groups.flat().some(e=>e.from===hopper&&e.to===chest));
  const g=transportRoutes(bp,new Map(),assembled);
  assert.equal(g.byBlock.has(chest),false);
  assert.ok(g.byBlock.has(mobile));
  assert.equal(g.byBlock.get(mobile),g.byBlock.get(stationary));
  add([2,1,1],'minecraft:stone');
  assert.notEqual(transportRoutes(bp,new Map(),assembled).byBlock.get(stationary),g.byBlock.get(mobile));
});
test('redstone ports use output face, not rotation of the top; dispenser never injects into a chest',()=>{
  const {bp,add}=scene();bp.dataVersion=3955;
  const dropper=add([2,2,2],'minecraft:dropper',{facing:'east'});
  const crafter=add([3,2,2],'minecraft:crafter',{orientation:'up_west'});
  const chest=add([3,3,2],'minecraft:chest');
  const dispenser=add([3,3,3],'minecraft:dispenser',{facing:'north'});
  const g=transportRoutes(bp),edges=g.groups.flat();
  assert.ok(edges.some(e=>e.from===dropper&&e.to===crafter&&e.directed));
  assert.ok(edges.some(e=>e.from===crafter&&e.to===chest&&e.directed));
  assert.notEqual(g.byBlock.get(dispenser),g.byBlock.get(chest));
  assert.deepEqual([...g.exits.get(dispenser)!],['north']);
  bp.dataVersion=3465;assert.equal(transportRoutes(bp).byBlock.has(crafter),false);
});
test('normal extracting funnel drops at its mouth; mounted funnel hands off onto its surface',()=>{
  for(const metal of ['andesite','brass']){
    const {bp,add}=scene();
    add([0,1,1],'minecraft:barrel');
    const mouth=add([1,1,1],'create:'+metal+'_funnel',{facing:'east',extracting:'true'});
    const chest=add([2,1,1],'minecraft:chest');
    const g=transportRoutes(bp);
    assert.ok(g.exits.get(mouth)?.has('east'));assert.ok(!g.byBlock.has(chest));
    bp.palette[mouth.state].properties.extracting='false';
    assert.ok(!transportRoutes(bp).exits.has(mouth));
    bp.palette[mouth.state]={name:'create:'+metal+'_belt_funnel',properties:{shape:'pushing',facing:'east'}};
    const depot=add([1,0,1],'create:depot'),mounted=transportRoutes(bp);
    assert.ok(!mounted.exits.has(mouth));assert.ok(mounted.groups.flat().some(e=>e.from===mouth&&e.to===depot));
  }
});
test('open and blocked terminal belts, gravity chutes and directional drain outputs',()=>{
  const {bp,add}=scene(),belt=add([1,2,2],'create:belt',{facing:'east',part:'end',slope:'horizontal'});
  const chute=add([4,2,2],'create:chute',{facing:'down'});
  assert.ok(transportRoutes(bp).exits.get(belt)?.has('east'));
  assert.ok(transportRoutes(bp).exits.get(chute)?.has('down'));
  add([4,1,2],'minecraft:stone');const drain=add([2,2,2],'create:item_drain');
  const g=transportRoutes(bp);
  assert.ok(!g.exits.has(belt)&&!g.exits.has(chute));assert.ok(g.exits.get(drain)?.has('east'));
  add([3,2,2],'create:depot');assert.ok(!transportRoutes(bp).exits.has(drain));
});
test('head-on non-pushing funnel intercepts belt end before spill or handoff',()=>{
  const {bp,add}=scene(),b=add([1,0,1],'create:belt',{part:'end',slope:'horizontal',facing:'west'});
  const f=add([1,1,1],'create:andesite_belt_funnel',{shape:'retracted',facing:'east'});
  assert.ok(!transportRoutes(bp).exits.has(b));
  const d=add([0,0,1],'create:item_drain');
  assert.ok(!transportRoutes(bp).groups.flat().some(e=>e.from===b&&e.to===d));
  bp.palette[f.state].properties.shape='pushing';
  assert.ok(transportRoutes(bp).groups.flat().some(e=>e.from===b&&e.to===d));
});
test('dropper inserts directly into connected item vault',()=>{
  const {bp,add}=scene(),d=add([0,0,0],'minecraft:dropper',{facing:'up'});
  const v=add([0,1,0],'create:item_vault',{axis:'z'});
  const g=transportRoutes(bp);assert.ok(g.groups.flat().some(e=>e.from===d&&e.to===v&&e.directed));assert.ok(!g.exits.has(d));
});
test('empty allow-list stops a head-on belt segment but leaves a side passage open',()=>{
  const {bp,add}=scene(),belt=(x:number,part:string)=>add([x,0,0],'create:belt',{part,slope:'horizontal',facing:'east'});
  const first=belt(0,'start'),middle=belt(1,'middle'),end=belt(2,'end');
  const f=add([1,1,0],'create:brass_belt_funnel',{shape:'pulling',facing:'west'},{Filter:{id:'create:filter'}});
  const speeds=new Map([[first,-16],[middle,-16],[end,-16]]);
  const g=transportRoutes(bp,speeds);assert.ok(!g.byBlock.has(f));
  assert.ok(g.groups.flat().some(e=>e.from===first&&e.to===middle));
  assert.ok(!g.groups.flat().some(e=>e.from===middle&&e.to===end));
  bp.palette[f.state].properties.facing='north';
  const side=transportRoutes(bp,speeds);assert.ok(!side.byBlock.has(f));
  assert.ok(side.groups.flat().some(e=>e.from===middle&&e.to===end));
});
test('1.21 crafter shares the same vault receiver as a dropper',()=>{
  const {bp,add}=scene();bp.dataVersion=3955;
  const c=add([7,5,5],'minecraft:crafter',{orientation:'east_up'});
  const v=add([8,5,5],'create:item_vault',{axis:'z'});
  const g=transportRoutes(bp);assert.ok(g.groups.flat().some(e=>e.from===c&&e.to===v&&e.directed));assert.ok(!g.exits.has(c));
});

test('tunnel belt end hands items into an open smart chute until a vertical chute covers it',()=>{
  const {bp,add}=scene();
  const belt=add([3,2,13],'create:belt',{facing:'west',part:'start',slope:'horizontal'});
  add([3,3,13],'create:brass_tunnel',{axis:'x',shape:'straight'},{Flaps:[4,5]});
  const chute=add([4,2,13],'create:smart_chute');
  const connected=()=>transportRoutes(bp).groups.flat().some(e=>e.from===belt&&e.to===chute);
  assert.equal(connected(),true);
  add([4,3,13],'create:chute',{facing:'down'});
  assert.equal(connected(),false);
});

test('downhill discharge and tunnel distribution follow the receiving belt rotation',()=>{
  const {bp,add}=scene();
  const ramp=add([3,1,4],'create:belt',{part:'start',slope:'upward',facing:'south'});
  const across=add([3,1,3],'create:belt',{part:'end',slope:'horizontal',facing:'east'});
  const tunnel=add([3,2,3],'create:brass_tunnel',{axis:'x',shape:'cross'});
  const basin=add([4,1,3],'create:basin',{facing:'down'});
  function route(rpm:number){return transportRoutes(bp,new Map([[ramp,rpm],[across,-16]])).groups.flat();}
  const down=route(-16),up=route(16);
  assert.ok(down.some(e=>e.from===ramp&&e.to===across&&e.directed));
  assert.ok(!down.some(e=>e.from===tunnel&&e.to===ramp));
  assert.ok(up.some(e=>e.from===tunnel&&e.to===ramp&&e.directed));
  assert.ok(!up.some(e=>e.from===ramp&&e.to===across));
  assert.ok(down.some(e=>e.from===across&&e.to===basin&&e.directed));
});

test('belt ends share direct inputs, including a modded block using the Create depot entity',()=>{
  for(const [id,nbt,accept] of [
    ['create:depot',undefined,true],['create:weighted_ejector',undefined,true],['create:millstone',undefined,true],
    ['example:new_platform',{id:'create:depot'},true],['example:depot',{id:'example:depot'},false]
  ] as const){
    const {bp,add}=scene(),source=add([0,1,0],'create:belt',{part:'end',facing:'east',slope:'horizontal'});
    const target=add([1,1,0],id,{},nbt);
    assert.equal(transportRoutes(bp).groups.flat().some(e=>e.from===source&&e.to===target),accept,id);
  }
});
test('both belts feeding a drain keep their incoming arrows',()=>{
  const {bp,add}=scene(),left=add([0,1,0],'create:belt',{part:'end',facing:'east',slope:'horizontal'});
  const pool=add([1,1,0],'create:item_drain'),right=add([2,1,0],'create:belt',{part:'start',facing:'east',slope:'horizontal'});
  const edges=transportRoutes(bp,new Map([[left,-16],[right,16]])).groups.flat();
  assert.equal(edges.length,2);assert.ok(edges.every(e=>e.to===pool&&e.directed));
});
test('a crushing gap uses its inlet direction and hands off one level lower',()=>{
  const {bp,add}=scene(),source=add([1,2,0],'create:belt',{part:'end',facing:'east',slope:'horizontal'});
  const first=add([2,2,0],'create:crushing_wheel_controller',{facing:'east'});
  const second=add([3,1,0],'create:crushing_wheel_controller',{facing:'down'});
  const depot=add([3,0,0],'create:depot'),wrong=add([3,2,0],'create:depot');
  const g=transportRoutes(bp),edges=g.groups.flat();
  for(const [a,b] of [[source,first],[first,second],[second,depot]])assert.ok(edges.some(e=>e.from===a&&e.to===b));
  assert.equal(g.byBlock.has(wrong),false);
  bp.palette[first.state].properties.facing='west';
  assert.ok(!transportRoutes(bp).groups.flat().some(e=>e.from===source&&e.to===first));
});
test('a static chest at the intake mouth is not pulled, nor does a chute pull from an upright saw',()=>{
  const {bp,add}=scene(),barrel=add([0,1,0],'minecraft:barrel'),mouth=add([1,1,0],'create:andesite_funnel',{facing:'east',extracting:'false'});
  const chest=add([2,1,0],'minecraft:chest'),saw=add([0,3,3],'create:mechanical_saw',{facing:'up'}),chute=add([0,2,3],'create:chute',{facing:'down'});
  const g=transportRoutes(bp);
  assert.ok(g.groups.flat().some(e=>e.from===mouth&&e.to===barrel));assert.ok(!g.byBlock.has(chest));
  assert.ok(!g.groups.flat().some(e=>e.from===saw&&e.to===chute));
});
test('an empty tunnel allow-list blocks discharge to air; a solid launch target is not a receiver',()=>{
  const {bp,add}=scene(),belt=add([0,0,0],'create:belt',{part:'end',facing:'east',slope:'horizontal'});
  add([0,1,0],'create:brass_tunnel',{axis:'x',shape:'straight'},{Filters:[{Side:5,Filter:{id:'create:filter'}}]});
  const launch=add([0,1,2],'create:weighted_ejector',{facing:'east'},{HorizontalDistance:3,VerticalDistance:0});
  const target=add([3,1,2],'minecraft:stone');
  const g=transportRoutes(bp);assert.ok(!g.exits.has(belt));assert.ok(!g.byBlock.has(target));assert.ok(g.exits.has(launch));
  bp.palette[target.state].name='create:depot';assert.ok(transportRoutes(bp).groups.flat().some(e=>e.from===launch&&e.to===target));
});

test('inactive stacked wheels resolve sideways, and andesite distribution needs a flap on that side',()=>{
  const {bp,add}=scene(),lo=add([2,0,2],'create:crushing_wheel',{axis:'z'}),hi=add([2,2,2],'create:crushing_wheel',{axis:'z'});
  const gap=add([2,1,2],'create:crushing_wheel_controller',{valid:'false',facing:'down'});
  const belt=add([3,0,2],'create:belt',{part:'middle',slope:'horizontal',facing:'north'});
  add([3,1,2],'create:belt',{part:'middle',slope:'horizontal',facing:'north'});
  const tunnel=add([3,2,2],'create:andesite_tunnel',{axis:'z',shape:'cross'},{Sides:[4,5],Flaps:[4]});
  const edges=(rpm:number)=>transportRoutes(bp,new Map([[lo,rpm],[hi,-rpm]])).groups.flat();
  assert.ok(edges(-16).some(e=>e.from===gap&&e.to===belt&&!e.requiresRotation));
  assert.ok(!edges(-16).some(e=>e.from===tunnel&&e.to===gap));
  assert.ok(edges(16).some(e=>e.from===tunnel&&e.to===gap));
  // No known rotation keeps both potential paths. A simulated stop removes them.
  assert.ok(transportRoutes(bp).groups.flat().some(e=>e.from===gap&&e.to===belt&&e.requiresRotation));
  assert.ok(!edges(0).some(e=>e.from===gap&&e.to===belt));
  const empty=add([0,0,0],'create:andesite_tunnel',{}, {Sides:[4,5],Flaps:[]});
  tunnel.nbt=empty.nbt;
  assert.ok(!edges(16).some(e=>e.from===tunnel&&e.to===gap));
});

test('红石与物流联动：锁定只截断黄铜漏斗支路，解除后恢复出料和掉落出口',()=>{
 const {bp,add}=scene(),lever=add([2,2,2],'minecraft:lever',{face:'floor'});
 add([2,1,2],'minecraft:stone');
 const funnel=add([3,1,2],'create:brass_funnel',{facing:'south',extracting:'true',powered:'false'});
 const chest=add([3,1,1],'minecraft:chest'),hopper=add([3,0,1],'minecraft:hopper',{facing:'down'});
 const circuit=redstoneGraph(bp);
 for(const enabled of [false,true,false]){
   const signals=simulateTriggers(bp,circuit,new Map([[lever,{enabled,strength:15}]]));
   const routes=transportRoutes(bp,new Map(),new Set(),signals.simulatedPower),edges=routes.groups.flat();
   assert.equal(edges.some(e=>e.from===chest&&e.to===funnel),!enabled);
   assert.equal(routes.exits.has(funnel),!enabled);
   assert.ok(edges.some(e=>e.from===chest&&e.to===hopper));
 }
 assert.equal(bp.palette[funnel.state].properties.powered,'false');
});
test('a hopper or funnel feeding a deployer joins the route; a chute below can empty it',()=>{
  const {bp,add}=scene();
  const chest=add([1,3,1],'minecraft:chest',{facing:'north'}),hopper=add([1,2,1],'minecraft:hopper',{facing:'down'});
  const hand=add([1,1,1],'create:deployer',{facing:'north'}),chute=add([1,0,1],'create:chute',{facing:'down'});
  const g=transportRoutes(bp),group=g.byBlock.get(hopper);
  assert.notEqual(group,undefined);
  for(const b of [chest,hand,chute])assert.equal(g.byBlock.get(b),group);
  assert.ok(g.groups[group!].some(e=>e.from===hopper&&e.to===hand));
});

test('confirmed stops override stored saw speeds and the saved crushing gap direction',()=>{
  const {bp,add}=scene(),saw=add([2,1,2],'create:mechanical_saw',{facing:'up',axis_along_first:'false'},{Speed:64});
  const wheel=add([5,2,2],'create:crushing_wheel',{axis:'z'}),gap=add([6,2,2],'create:crushing_wheel_controller',{facing:'down',valid:'true'});
  add([7,2,2],'create:crushing_wheel',{axis:'z'});
  const out=add([3,1,2],'create:depot'),below=add([6,1,2],'create:depot');
  for(const stopped of [false,true]){
    const edges=transportRoutes(bp,stopped?new Map([[saw,0],[wheel,0]]):new Map()).groups.flat();
    assert.equal(edges.some(e=>e.from===saw&&e.to===out),!stopped);
    assert.equal(edges.some(e=>e.from===gap&&e.to===below),!stopped);
  }
});
