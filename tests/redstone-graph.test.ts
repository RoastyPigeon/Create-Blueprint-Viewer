import test from 'node:test';
import assert from 'node:assert/strict';
import {signalAppearances} from '../src/debug/signal-appearance.ts';
import {dustSource,redstoneGraph,traceSignal} from '../src/redstone-graph.ts';
import {builtinConduction} from '../src/conduction.ts';
import {simulateTriggers,adjustableSource,type SignalOverride} from '../src/redstone-triggers.ts';
import type {Block,Blueprint} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';
test('双向粉线路从实际供电端衰减，信息卡和输出读数一致，撤掉开关后陈旧电量消失',()=>{
 const {bp,add}=scene();
 const levers=[0,6].map(x=>add([x,1,0],'minecraft:lever',{face:'floor',powered:String(x===6)}));
 const wires=Array.from({length:5},(_,i)=>add([i+1,1,0],'minecraft:redstone_wire',{west:'side',east:'side',power:'15'}));
 const g=redstoneGraph(bp);
 for(const source of [1,0,-1]){
  const out=simulateTriggers(bp,g,source===1?new Map():new Map(levers.map((b,i)=>[b,{enabled:i===source,strength:15}])));
  const values=source<0?[0,0,0,0,0]:source?[11,12,13,14,15]:[15,14,13,12,11];
  assert.deepEqual(wires.map(w=>out.levels.get(w)),values);
  assert.deepEqual(wires.map(w=>out.outputs.get(w)),values);
  const before=traceSignal(g,wires[2],true,out),after=traceSignal(g,wires[2],false,out);
  for(const e of g.edges.filter(e=>e.kind==='红石粉')){
   const strong=source<0?undefined:values[wires.indexOf(e.from)]>values[wires.indexOf(e.to)]?e.from:e.to;
   assert.equal(dustSource(e,out),strong);
   if(source<0)assert.ok(before.has(e)&&after.has(e));
   else assert.notEqual(before.has(e),after.has(e));
  }
  if(source>=0)assert.ok([...before].some(e=>e.from===levers[source]));
 }
});
test('两端等强交界、耗尽和未知信号只连线，不伪造来路或反向穿过交界',()=>{
 const {bp,add}=scene();
 const wires=Array.from({length:4},(_,i)=>add([i+1,1,0],'minecraft:redstone_wire',{west:'side',east:'side',power:'0'}));
 const graph=redstoneGraph(bp),edge=graph.edges.find(e=>e.from===wires[1]&&e.to===wires[2])!;
 const levels={outputs:new Map(wires.map((b,i)=>[b,[15,14,14,15][i]])),unknown:new Set<Block>()};
 assert.equal(dustSource(edge,levels),undefined);
 assert.ok(![...traceSignal(graph,wires[1],true,levels)].some(e=>e.to===wires[3]));
 levels.outputs.set(wires[2],13);
 levels.unknown.add(wires[1]);
 assert.equal(dustSource(edge,levels),undefined);
 levels.unknown.clear();
 levels.outputs.set(wires[1],1); levels.outputs.set(wires[2],0);
 assert.equal(dustSource(edge,levels),undefined);
});
for(const name of ['minecraft:powered_rail','minecraft:activator_rail'])test(name+' 只从通电点传八格，断电端不延长距离',()=>{
 const {bp,add}=scene();
 const source=add([0,0,1],'minecraft:lever',{face:'floor',powered:'true'});
 add([9,0,1],'minecraft:lever',{face:'floor',powered:'false'});
 const rails=Array.from({length:10},(_,x)=>add([x,0,0],name,{shape:'east_west',powered:'true'}));
 const g=redstoneGraph(bp);
 const active=simulateTriggers(bp,g,new Map());
 assert.equal(active.activeRailEdges.size,8);
 assert.deepEqual(rails.map(r=>active.simulatedPower.get(r)),[...Array(9).fill(true),false]);
 const off=simulateTriggers(bp,g,new Map([[source,{enabled:false,strength:15}]]));
 assert.equal(off.activeRailEdges.size,0);assert.ok(rails.every(b=>off.simulatedPower.get(b)===false));
});
test('空容器比较器、失去侧锁的中继器和面对面触点从当前邻居重新计算',()=>{
 const {bp,add}=scene();
 const cmp=add([0,1,0],'minecraft:comparator',{facing:'east',powered:'true'});
 add([1,1,0],'minecraft:barrel');const lamp=add([-1,1,0],'minecraft:redstone_lamp',{lit:'true'});
 const repeater=add([5,1,0],'minecraft:repeater',{facing:'east',locked:'true',powered:'false'});
 add([6,1,0],'minecraft:redstone_block');
 const a=add([9,1,0],'create:redstone_contact',{facing:'east',powered:'false'});
 const b=add([10,1,0],'create:redstone_contact',{facing:'west',powered:'false'});
 const r=simulateTriggers(bp,redstoneGraph(bp),new Map()),models=signalAppearances(bp,r);
 assert.equal(r.unknown.has(cmp),false);assert.equal(r.outputs.get(cmp),0);
 assert.equal(models.get(lamp)?.properties.lit,'false');
 assert.equal(r.outputs.get(repeater),15);assert.equal(models.get(repeater)?.properties.locked,'false');
 assert.equal(r.outputs.get(a),15);assert.equal(r.outputs.get(b),15);
});
function scene(){
  const bp:Blueprint={name:'红石走线测试',size:[300,4,8],blocks:[],palette:[],warnings:[],entities:0};
  function add(pos:Block['pos'],name:string,properties:Record<string,string>={},nbt?:Tag){
    const state=bp.palette.push({name,properties})-1,b={pos,state,nbt};bp.blocks.push(b);return b;
  }
  return {bp,add};
}
test('按钮通过安装面强充能，玻璃隔断线路，弱充能不能接力点亮下一段粉',()=>{
  const {bp,add}=scene(),button=add([0,1,0],'minecraft:stone_button',{face:'wall',facing:'west'});
  const stone=add([1,1,0],'minecraft:stone'),wire=add([2,1,0],'minecraft:redstone_wire',{east:'side',west:'side'});
  add([3,1,0],'minecraft:stone');const end=add([4,1,0],'minecraft:redstone_wire',{west:'side'});
  let g=redstoneGraph(bp);assert.ok(g.edges.some(e=>e.from===button&&e.to===wire&&e.via===stone));
  assert.ok(![...traceSignal(g,button,false)].some(e=>e.to===end));
  bp.palette[stone.state].name='minecraft:glass';g=redstoneGraph(bp);assert.equal(traceSignal(g,button,false).size,0);
});
test('粉线上坡受净空约束，中继器的侧锁要求有向输出',()=>{
  const {bp,add}=scene(),lo=add([0,0,0],'minecraft:redstone_wire',{east:'up'}),hi=add([1,1,0],'minecraft:redstone_wire',{west:'side'});
  add([1,0,0],'minecraft:stone');const main=add([4,1,0],'minecraft:repeater',{facing:'west'}),side=add([4,1,1],'minecraft:repeater',{facing:'south'});
  let g=redstoneGraph(bp);assert.ok(g.edges.some(e=>e.from===lo&&e.to===hi&&e.both));assert.ok(g.edges.some(e=>e.from===side&&e.to===main&&e.kind==='侧锁'));
  add([0,1,0],'minecraft:stone');bp.palette[side.state].properties.facing='north';g=redstoneGraph(bp);
  assert.ok(!g.edges.some(e=>e.both||e.kind==='侧锁'));
});
test('无线收发匹配考虑有序频率和默认距离',()=>{
  const {bp,add}=scene();
  function link(x:number,receiver:boolean,items:string[]){
    const stack=(value:string):Tag=>({type:10,value:{id:{type:8,value}}});
    return add([x,0,0],'create:redstone_link',{receiver:String(receiver)},{type:10,value:{FrequencyFirst:stack(items[0]),FrequencyLast:stack(items[1])}});
  }
  const items=['minecraft:stone','minecraft:stick'],send=link(0,false,items),receiver=link(22,true,items);
  link(35,true,[...items].reverse());link(270,true,items);
  const g=redstoneGraph(bp);assert.deepEqual(g.edges.map(e=>[e.from,e.to]),[[send,receiver]]);
  assert.equal(traceSignal(g,receiver,true).size,1);assert.equal(traceSignal(g,receiver,false).size,0);
});
test('只有接入线路的负载入网；计时器隔着一格保险库激活打包机',()=>{
  const {bp,add}=scene(),timer=add([2,1,1],'create:pulse_timer',{facing:'east'});
  const vault=add([1,1,1],'create:item_vault'),pkg=add([1,2,1],'create:packager');
  const idle=add([9,0,0],'create:packager'),glass=add([0,1,1],'create:framed_glass');
  const graph=redstoneGraph(bp);
  assert.ok(graph.edges.some(e=>e.from===timer&&e.via===vault&&e.to===pkg));
  assert.ok(graph.sources.has(timer));assert.ok(!graph.byBlock.has(idle)&&!graph.byBlock.has(glass));
});
test('朝下观察不向目标回供；伸出的活塞头归属其受准连接控制的底座',()=>{
  const {bp,add}=scene(),observer=add([2,2,2],'create:content_observer',{target:'floor',facing:'north'});
  const funnel=add([2,1,2],'create:andesite_funnel'),base=add([3,1,2],'minecraft:sticky_piston',{extended:'true',facing:'east'});
  const head=add([4,1,2],'minecraft:piston_head',{type:'sticky',facing:'east'});
  const graph=redstoneGraph(bp);
  assert.ok(graph.edges.some(e=>e.from===funnel&&e.to===observer&&e.kind==='读取目标'));
  assert.ok(!graph.edges.some(e=>e.from===observer&&e.to===funnel));
  assert.ok(graph.edges.some(e=>e.from===observer&&e.to===base&&e.kind.includes('准连接')));
  assert.equal(graph.headToBase.get(head),base);
});
test('隔块取决于方块状态；双台阶导电，半台阶不导电',()=>{
  const {bp,add}=scene(),timer=add([0,0,0],'create:pulse_timer',{facing:'west'});
  const slab=add([1,0,0],'minecraft:stone_slab',{type:'bottom'}),chute=add([2,0,0],'create:smart_chute');
  assert.equal(redstoneGraph(bp).edges.length,0);bp.palette[slab.state].properties.type='double';
  assert.ok(redstoneGraph(bp).edges.some(e=>e.from===timer&&e.via===slab&&e.to===chute));
});
test('动力铁轨沿轨道传递八次，侧放或过远的轨道不入网',()=>{
  const {bp,add}=scene();add([0,1,0],'minecraft:lever',{face:'floor'});
  const rails=Array.from({length:10},(_,x)=>add([x,0,0],'minecraft:powered_rail',{shape:'east_west'}));
  const side=add([1,0,1],'minecraft:powered_rail',{shape:'north_south'});
  const g=redstoneGraph(bp);assert.equal(g.edges.filter(e=>e.kind==='铁轨传电').length,8);
  assert.ok(g.byBlock.has(rails[8])&&!g.byBlock.has(rails[9])&&!g.byBlock.has(side));
});

test('隔块线路使用接收端查询的面，导出的否优先于内置判断',()=>{
  const {bp,add}=scene(),button=add([0,1,0],'minecraft:stone_button',{face:'wall',facing:'west'});
  const relay=add([1,1,0],'example:relay'),lamp=add([2,1,0],'minecraft:redstone_lamp');
  const connected=(side:string)=>redstoneGraph(bp,(s,d)=>s===bp.palette[relay.state]?d===side:undefined)
    .edges.some(e=>e.from===button&&e.to===lamp&&e.via===relay);
  assert.equal(connected('west'),true);
  bp.palette[relay.state].name='minecraft:stone';
  assert.equal(connected('east'),false);
});

test('两源合流，关闭强源后保留模拟量，末端中继器再生',()=>{
  const {bp,add}=scene(),lever=add([0,1,0],'minecraft:lever',{powered:'true'});
  const weak=add([1,1,1],'minecraft:light_weighted_pressure_plate',{power:'3'});
  const wire=(x:number,power:string)=>add([x,1,0],'minecraft:redstone_wire',{east:'side',west:'side',power});
  const first=wire(1,'15'),second=wire(2,'14'),repeater=add([3,1,0],'minecraft:repeater',{facing:'west',powered:'true'}),end=wire(4,'15');
  const graph=redstoneGraph(bp),overrides=new Map<Block,SignalOverride>();
  const render=()=>signalAppearances(bp,simulateTriggers(bp,graph,overrides));
  const run=()=>[lever,weak,first,second,repeater,end].map(b=>simulateTriggers(bp,graph,overrides).outputs.get(b));
  assert.deepEqual(run(),[15,0,15,14,15,15]);overrides.set(weak,{enabled:true,strength:3});overrides.set(lever,{enabled:false,strength:15});
  assert.deepEqual(run(),[0,3,3,2,15,15]);overrides.set(weak,{enabled:true,strength:9});
  assert.equal(render().get(second)?.properties.power,'8');
  assert.equal(render().has(repeater),false);
  assert.deepEqual(run(),[0,9,9,8,15,15]);overrides.set(weak,{enabled:false,strength:9});
  assert.equal(render().get(repeater)?.properties.powered,'false');
  assert.equal(render().get(end)?.properties.power,'0');
  assert.deepEqual(run(),[0,0,0,0,0,0]);overrides.clear();
  assert.equal(render().get(weak)?.properties.power,'0');
  assert.deepEqual(run(),[15,0,15,14,15,15]);
});
test('智能侦测器切换火把，另一路手动输出仍给活塞供电',()=>{
  const {bp,add}=scene(),sensor=add([0,2,0],'create:content_observer',{target:'floor'});
  const torch=add([0,2,1],'minecraft:redstone_wall_torch',{facing:'south',lit:'true'});
  const piston=add([0,0,1],'minecraft:piston',{facing:'north'});
  const second=add([1,1,1],'create:content_observer',{facing:'east'});
  const graph=redstoneGraph(bp),on=new Map<Block,SignalOverride>([[sensor,{enabled:true,strength:15}]]);
  let sim=simulateTriggers(bp,graph,on);assert.equal(sim.outputs.get(torch),0);
  assert.equal(signalAppearances(bp,sim).get(torch)?.properties.lit,'false');assert.equal(sim.levels.get(piston),0);
  on.set(second,{enabled:true,strength:15});sim=simulateTriggers(bp,graph,on);assert.equal(sim.levels.get(piston),15);
});

test('受控方块只改外观，恢复后回到原值，未知输入和无关线路不受影响',()=>{
  for(const [name,prop,off,on] of [
    ...['andesite_funnel','brass_funnel','andesite_belt_funnel','brass_belt_funnel','smart_chute','clutch','gearshift','cart_assembler','packager'].map(id=>['create:'+id,'powered','false','true']),
    ['minecraft:hopper','enabled','true','false'],['minecraft:redstone_lamp','lit','false','true'],
    ['minecraft:oak_trapdoor','open','false','true'],['minecraft:oak_fence_gate','open','false','true'],
    ['create:controller_rail','power','0','7']
  ]){
    const {bp,add}=scene(),plate=add([0,1,0],'minecraft:heavy_weighted_pressure_plate',{power:'0'});
    const load=add([0,0,0],name,{[prop]:off}),idle=add([3,0,0],name,{[prop]:on});
    const graph=redstoneGraph(bp),sim=simulateTriggers(bp,graph,new Map([[plate,{enabled:true,strength:7}]]));
    const looks=signalAppearances(bp,sim);
    assert.equal(looks.get(load)?.properties[prop],on,name);
    if(name.endsWith('_door')||prop==='open'||name==='create:controller_rail'||name==='create:packager'||name==='create:cart_assembler')assert.equal(looks.has(idle),false);
    else assert.equal(looks.get(idle)?.properties[prop],off,name);assert.equal(bp.palette[load.state].properties[prop],off);
    sim.unknown.add(load);assert.equal(signalAppearances(bp,sim).has(load),false);
    assert.equal(signalAppearances(bp,simulateTriggers(bp,graph,new Map())).has(load),false);
  }
});
test('门上下两半共用信号，旁边一扇不动，铜灯不凭输入翻转亮灭',()=>{
  const {bp,add}=scene(),lever=add([0,1,0],'minecraft:lever',{powered:'false'});
  const door=(x:number,y:number)=>add([x,y,0],'minecraft:iron_door',{half:y?'upper':'lower',open:'false',powered:'false'});
  const lower=door(1,0),upper=door(1,1),other=door(2,1);
  const bulb=add([0,1,1],'minecraft:copper_bulb',{powered:'false',lit:'true'});
  const looks=signalAppearances(bp,simulateTriggers(bp,redstoneGraph(bp),new Map([[lever,{enabled:true,strength:15}]])));
  for(const half of [lower,upper])assert.equal(looks.get(half)?.properties.open,'true');
  assert.equal(looks.has(other),false);assert.equal(looks.get(bulb)?.properties.lit,'true');
});
test('只有可变强度信号源提供模拟滑条',()=>{
 const variable=(name:string,properties:Record<string,string>={})=>adjustableSource({name,properties});
 for(const id of ['heavy_weighted_pressure_plate','light_weighted_pressure_plate','comparator','daylight_detector'])assert.ok(variable('minecraft:'+id));
 for(const id of ['lever','stone_button','stone_pressure_plate'])assert.equal(variable('minecraft:'+id),false);
 assert.ok(variable('create:redstone_link',{receiver:'true'}));assert.equal(variable('create:redstone_link',{receiver:'false'}),false);
});

test('弹射置物台共用邻块信号输入，安装块可传电，连续两块圆石不可接力',()=>{
 const {bp,add}=scene(),lever=add([4,3,5],'minecraft:lever',{face:'floor',powered:'true'});
 const support=add([4,2,5],'minecraft:cobblestone'),via=add([4,2,4],'create:weighted_ejector');
 const direct=add([4,3,6],'create:weighted_ejector');
 add([5,2,5],'minecraft:cobblestone');const beyond=add([6,2,5],'create:weighted_ejector');
 const graph=redstoneGraph(bp);
 assert.ok(graph.edges.some(e=>e.from===lever&&e.via===support&&e.to===via&&e.kind==='锁定弹射'));
 assert.ok(graph.edges.some(e=>e.from===lever&&!e.via&&e.to===direct));
 assert.ok(!graph.byBlock.has(beyond));
 assert.equal(simulateTriggers(bp,graph,new Map()).levels.get(via),15);
 assert.equal(simulateTriggers(bp,graph,new Map([[lever,{enabled:false,strength:15}]])).levels.get(via),0);
});

test('漏斗、智能溜槽与矿车装配站共用直接与隔块输入，未接线的同类方块不入网',()=>{
 for(const [id,kind] of [
  ['minecraft:hopper','锁定漏斗'],['create:andesite_funnel','暂停漏斗传输'],['create:andesite_belt_funnel','暂停漏斗传输'],
  ['create:brass_funnel','暂停漏斗传输'],['create:brass_belt_funnel','暂停漏斗传输'],
  ['create:smart_chute','锁定智能溜槽'],['create:cart_assembler','矿车经过时控制装拆'],
 ]){
  const {bp,add}=scene(),lever=add([0,1,0],'minecraft:lever',{face:'floor',powered:'true'});
  const support=add([0,0,0],'minecraft:stone'),direct=add([1,1,0],id),through=add([0,0,1],id),idle=add([5,0,0],id);
  const g=redstoneGraph(bp);assert.ok(g.edges.some(e=>e.from===lever&&e.to===direct&&!e.via&&e.kind===kind),id);
  assert.ok(g.edges.some(e=>e.from===lever&&e.to===through&&e.via===support&&e.kind===kind),id);
  assert.ok(!g.byBlock.has(idle));assert.equal(simulateTriggers(bp,g,new Map()).levels.get(through),15);
  assert.equal(simulateTriggers(bp,g,new Map([[lever,{enabled:false,strength:15}]])).levels.get(through),0);
 }
});

test('新增的输出和接收端保留强度和校频侧限制',()=>{
 for(const id of ['minecraft:tripwire_hook','minecraft:sculk_sensor','minecraft:calibrated_sculk_sensor']){
  const {bp,add}=scene(),source=add([2,2,2],id,{facing:'east',powered:'true',power:id.endsWith('sensor')?'6':'15'});
  const a=add([3,2,2],'create:sticker'),b=add([2,3,2],'minecraft:note_block'),c=add([2,2,3],'create:steam_whistle'),west=add([1,2,2],'minecraft:note_block');
  const graph=redstoneGraph(bp),sim=simulateTriggers(bp,graph,new Map());
  for(const target of [a,b,c])assert.equal(sim.levels.get(target),0);
  const active=simulateTriggers(bp,graph,new Map([[source,{enabled:true,strength:6}]]));
  for(const target of [a,b,c])assert.equal(active.levels.get(target),id.endsWith('sensor')?6:15);
  assert.equal(graph.edges.some(e=>e.from===source&&e.to===west),id!=='minecraft:calibrated_sculk_sensor');
 }
});
test('拉杆给方块充能，带动方块旁的机械臂、机械手和动力合成器；玻璃不传，玫瑰石英灯自己发信号',()=>{
  const {bp,add}=scene(),lever=add([1,2,1],'minecraft:lever',{face:'floor',facing:'north',powered:'false'});
  const block=add([1,1,1],'create:experience_block'),arm=add([2,1,1],'create:mechanical_arm'),deployer=add([0,1,1],'create:deployer',{facing:'up'}),crafter=add([1,1,2],'create:mechanical_crafter',{facing:'north'}),far=add([4,1,1],'create:mechanical_arm');
  let g=redstoneGraph(bp);
  for(const [b,kind] of [[arm,'停用机械臂'],[deployer,'停用机械手'],[crafter,'上升沿立即合成']] as const)assert.ok(g.edges.some(e=>e.from===lever&&e.to===b&&e.via===block&&e.kind===kind),kind);
  assert.ok(!g.byBlock.has(far));
  bp.palette[block.state].name='minecraft:glass';g=redstoneGraph(bp);assert.equal(g.outgoing.get(lever)?.length??0,0);
  // shouldCheckWeakPower is false: the block behind a contact or lamp is not powered through it.
  bp.palette[block.state]={name:'create:redstone_contact',properties:{facing:'down'}};g=redstoneGraph(bp);
  assert.ok(!g.edges.some(e=>e.from===lever&&e.via===block));
});
test('导电按游戏导出的表：含特殊状态',()=>{
  const c=(name:string,properties:Record<string,string>={},face='up')=>builtinConduction({name,properties},face);
  for(const n of ['create:experience_block','minecraft:calcite','minecraft:barrel','create:gearbox','minecraft:slime_block','minecraft:target'])assert.equal(c(n),true,n);
  for(const n of ['minecraft:glass','minecraft:redstone_block','minecraft:observer','minecraft:honey_block','create:framed_glass','create:belt','create:rose_quartz_lamp'])assert.equal(c(n),false,n);
  assert.equal(builtinConduction({name:'create:rose_quartz_lamp',properties:{}}),true);
  assert.equal(c('minecraft:oak_slab',{type:'double'}),true);assert.equal(c('minecraft:oak_slab',{type:'top'}),false);
  assert.equal(c('create:chute',{shape:'encased'}),true);assert.equal(c('create:chute',{shape:'normal'}),false);
  assert.equal(c('someaddon:thing'),undefined);
});
test('模拟拉杆、桌铃、无线接收端强充能安装面；面对面的触点相接；比较器隔一块实心方块读容器',()=>{
  const {bp,add}=scene();
  const analog=add([0,1,0],'create:analog_lever',{face:'wall',facing:'east'}),stone=add([-1,1,0],'minecraft:stone'),lamp=add([-2,1,0],'minecraft:redstone_lamp');
  const bell=add([10,2,0],'create:desk_bell',{facing:'up'}),base=add([10,1,0],'minecraft:stone'),arm=add([11,1,0],'create:mechanical_arm');
  const link=add([20,1,0],'create:redstone_link',{facing:'east',receiver:'true'}),wall=add([19,1,0],'minecraft:stone'),press=add([18,1,0],'create:mechanical_arm');
  const a=add([30,1,0],'create:redstone_contact',{facing:'east'}),b=add([31,1,0],'create:redstone_contact',{facing:'west'});
  const barrel=add([42,1,0],'minecraft:barrel'),mid=add([41,1,0],'minecraft:stone'),cmp=add([40,1,0],'minecraft:comparator',{facing:'east',mode:'compare'});
  const g=redstoneGraph(bp),has=(from:Block,to:Block,via?:Block)=>g.edges.some(e=>e.from===from&&e.to===to&&(!via||e.via===via));
  assert.ok(has(analog,lamp,stone));assert.ok(has(bell,arm,base));assert.ok(has(link,press,wall));assert.ok(has(a,b)||has(b,a));assert.ok(has(barrel,cmp,mid));
});
