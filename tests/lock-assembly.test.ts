import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Block,Blueprint,State} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';
import type {DynamicStructure} from '../src/dynamic-structures.ts';
import {KineticOverlay} from '../src/kinetic-overlay.ts';
import {redstoneLocked} from '../src/redstone-lock.ts';
import {fluidRoutes} from '../src/fluid-routes.ts';

function scene(){
  const bp={name:'锁定与组装测试',size:[40,20,20],entities:0,warnings:[],palette:[] as State[],blocks:[] as Block[]} as Blueprint;
  const add=(pos:Block['pos'],name:string,properties:Record<string,string>={},nbt?:Record<string,Tag>)=>{
    const b={pos,state:bp.palette.push({name:name.includes(':')?name:'create:'+name,properties})-1,...(nbt?{nbt:{type:10,value:nbt} as Tag}:{})} as Block;bp.blocks.push(b);return b;
  };
  return {bp,add};
}
const slice={axis:1,mode:'all' as const,layer:0},none=new Set<Block>();
const draw=(o:KineticOverlay,bp:Blueprint,mode:KineticOverlay['mode'],selected?:Block)=>{o.mode=mode;return o.update(bp,true,selected,slice,none);};
const structure=(anchor:Block,...members:Block[])=>({anchor,kind:'机械轴承',members,children:[],index:1}) as DynamicStructure;

test('各元件按自己的方式读锁定：状态、NBT、漏斗反相；模拟值优先',()=>{
  const b={pos:[0,0,0],state:0} as Block,nbt=(on:number)=>({...b,nbt:{type:10,value:{Powered:{type:1,value:on}}}}) as Block;
  const s=(name:string,properties={})=>({name,properties}) as State;
  assert.ok(redstoneLocked(b,s('create:brass_funnel',{powered:'true'})));
  assert.ok(redstoneLocked(b,s('create:smart_chute',{powered:'true'})));
  assert.ok(redstoneLocked(nbt(1),s('create:mechanical_arm')));
  assert.ok(redstoneLocked(nbt(1),s('create:deployer')));
  assert.ok(!redstoneLocked(nbt(0),s('create:weighted_ejector')));
  assert.ok(redstoneLocked(b,s('minecraft:hopper',{enabled:'false'})));
  // Powered means something else on these.
  assert.ok(!redstoneLocked(b,s('create:mechanical_crafter',{powered:'true'})));
  assert.ok(!redstoneLocked(b,s('create:chute',{powered:'true'})));
  assert.ok(!redstoneLocked(b,s('create:brass_funnel',{powered:'true'}),new Map([[b,false]])));
});

test('漏斗被锁：走线截断、没有效率标记；关掉信号后都恢复，再打开又截断',()=>{
  const {bp,add}=scene();
  const top=add([2,3,2],'minecraft:barrel',{facing:'up'}),funnel=add([2,2,2],'andesite_funnel',{facing:'down',extracting:'true',powered:'true'});
  const chest=add([4,3,2],'minecraft:barrel',{facing:'up'}),hopper=add([4,2,2],'minecraft:hopper',{facing:'down',enabled:'false'}),end=add([4,1,2],'minecraft:barrel',{facing:'up'});
  const lever=add([3,2,2],'minecraft:lever',{face:'wall',facing:'east',powered:'true'});
  const lever2=add([5,2,2],'minecraft:lever',{face:'wall',facing:'east',powered:'true'});
  const o=new KineticOverlay();
  const edge=(a:Block,b:Block)=>o.ensureTransport(bp).groups.flat().some(e=>e.from===a&&e.to===b);
  const rate=()=>{draw(o,bp,'efficiency');return o.efficiencyInfo.get(funnel)?.[0].rate;};
  assert.equal(edge(top,funnel),false);assert.equal(edge(hopper,end),false);
  assert.match(rate()!.text!,/停用/);assert.ok(!draw(o,bp,'efficiency')!.has(funnel));assert.equal(o.efficiencyCounts.logistics,0);
  const set=(on:boolean)=>{for(const l of [lever,lever2])o.analysis.setSignal(l,{enabled:on,strength:15});};
  set(false);
  assert.equal(edge(top,funnel),true);assert.equal(edge(chest,hopper),true);assert.equal(edge(hopper,end),true);
  assert.ok(rate()!.perSecond!>0);assert.ok(draw(o,bp,'efficiency')!.has(funnel));
  set(true);
  assert.equal(edge(top,funnel),false);assert.match(rate()!.text!,/停用/);
  o.analysis.setSignal();
  assert.equal(edge(top,funnel),false);
});

test('机械臂被充能的方块停用：取放走线截断，关掉拉杆后恢复',()=>{
  const {bp,add}=scene(),i=(v:number)=>({type:3,value:v}) as Tag,str=(value:string)=>({type:8,value}) as Tag;
  const point=(x:number,mode:string)=>({Type:str('create:depot'),Mode:str(mode),Pos:{type:11,value:[x,0,0]}});
  const arm=add([5,1,5],'mechanical_arm',{ceiling:'false'},{Powered:{type:1,value:1},InteractionPoints:{type:9,value:[{type:10,value:point(-2,'TAKE')},{type:10,value:point(2,'DEPOSIT')}]} as Tag,Speed:i(0)});
  add([3,1,5],'depot');add([7,1,5],'depot');
  add([5,1,6],'experience_block');const lever=add([5,2,6],'minecraft:lever',{face:'floor',facing:'north',powered:'true'});
  const o=new KineticOverlay(),links=()=>o.ensureTransport(bp).groups.flat().filter(e=>e.from===arm||e.to===arm).length;
  assert.equal(links(),0);draw(o,bp,'efficiency');assert.match(o.efficiencyInfo.get(arm)![0].rate.text!,/停用/);
  o.analysis.setSignal(lever,{enabled:false,strength:15});
  draw(o,bp,'efficiency');assert.ok(o.efficiencyInfo.get(arm)![0].rate.perSecond!>0);
  assert.equal(links(),2);
});

test('动态结构：未组装计入效率和红石，组装后移出，拆解后恢复',()=>{
  const {bp,add}=scene();
  const anchor=add([2,1,2],'mechanical_bearing',{facing:'up'}),saw=add([2,2,2],'mechanical_saw',{facing:'up',axis_along_first:'false'}),still=add([8,2,2],'mechanical_saw',{facing:'up',axis_along_first:'false'});
  const block=add([2,3,2],'minecraft:stone'),lamp=add([3,3,2],'minecraft:redstone_lamp'),lever=add([2,4,2],'minecraft:lever',{face:'floor',facing:'north',powered:'false'});
  const o=new KineticOverlay(),s=structure(anchor,saw,block);
  const check=(assembled:boolean)=>{
    draw(o,bp,'efficiency');assert.equal(o.efficiencyInfo.has(saw),!assembled);assert.ok(o.efficiencyInfo.has(still));
    const g=o.ensureRedstone(bp);assert.equal(g.edges.some(e=>e.from===lever&&e.to===lamp&&e.via===block),!assembled);
  };
  check(false);o.setAssembled(s,true);check(true);o.setAssembled(s,false);check(false);
});

test('组装后结构里的走线和出口消失，连向外面的也断，拆解后恢复',()=>{
  const {bp,add}=scene();
  const anchor=add([0,0,0],'mechanical_bearing',{facing:'up'});
  const top=add([2,4,2],'minecraft:barrel',{facing:'up'}),a=add([2,3,2],'chute',{facing:'down'}),b=add([2,2,2],'chute',{facing:'down'}),end=add([2,1,2],'minecraft:barrel',{facing:'up'});
  const funnel=add([6,3,2],'andesite_funnel',{facing:'down',extracting:'true',powered:'false'}),store=add([6,4,2],'minecraft:barrel',{facing:'up'});
  const o=new KineticOverlay(),edges=()=>o.ensureTransport(bp).groups.flat();
  const has=(x:Block,y:Block)=>edges().some(e=>e.from===x&&e.to===y);
  const s=structure(anchor,top,a,b,funnel,store);
  o.ensureNetworks(bp);
  const before=edges().length;assert.ok(has(a,b)&&has(b,end)&&has(store,funnel));
  o.setAssembled(s,true);assert.ok(!has(a,b)&&!has(b,end)&&!has(store,funnel));
  o.setAssembled(s,false);assert.ok(has(a,b)&&has(b,end));assert.equal(edges().length,before);
});

test('组装后结构上的管道不再相连，储罐经对接的便携流体接口连到外面；接口被锁就断开',()=>{
  const {bp,add}=scene(),pipe=(...open:string[])=>Object.fromEntries(['north','south','east','west','up','down'].map(d=>[d,String(open.includes(d))]));
  const anchor=add([0,0,0],'mechanical_bearing',{facing:'up'});
  const tank=add([2,1,2],'fluid_tank',{}),inner=add([3,1,2],'fluid_pipe',pipe('west','east')),port=add([4,1,2],'portable_fluid_interface',{facing:'east'});
  const station=add([6,1,2],'portable_fluid_interface',{facing:'west'}),outer=add([7,1,2],'fluid_pipe',pipe('west','east')),end=add([8,1,2],'fluid_tank',{});
  const s=structure(anchor,tank,inner,port),apart=fluidRoutes(bp);
  assert.ok(apart.byBlock.has(inner));assert.notEqual(apart.byBlock.get(tank),apart.byBlock.get(outer));
  const on=fluidRoutes(bp,new Set([s]));
  assert.ok(!on.byBlock.has(inner));
  for(const b of [tank,port,station,end])assert.equal(on.byBlock.get(b),on.byBlock.get(outer));
  assert.ok(on.groups[on.byBlock.get(outer)!].some(e=>e.from===station&&e.to===port));
  const cut=fluidRoutes(bp,new Set([s]),new Map([[station,true]]));
  assert.ok(!cut.byBlock.has(tank));
  const o=new KineticOverlay();o.ensureNetworks(bp);
  o.setAssembled(s,true);assert.ok(!o.ensureFluids(bp).byBlock.has(inner));
  o.setAssembled(s,false);assert.ok(o.ensureFluids(bp).byBlock.has(inner));
});
