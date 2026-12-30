import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Block,Blueprint,State} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';
import {kineticNetworks} from '../src/kinetic-networks.ts';
import {networkPower} from '../src/kinetic-sources.ts';
import {propagate,simulateSpeeds} from '../src/kinetic-speeds.ts';
import {networkStress,sourceCapacity,stressLabel,stressNeed,stressNeedLabel} from '../src/kinetic-stress.ts';

type Entry=[Block['pos'],string,Record<string,string>,Record<string,Tag>?];
function scene(...entries:Entry[]):Blueprint{
  return {name:'应力测试',size:[40,40,40],entities:0,warnings:[],
    palette:entries.map(([,id,properties]):State=>({name:id.includes(':')?id:'create:'+id,properties})),
    blocks:entries.map(([pos,,,nbt],state)=>({pos,state,...(nbt?{nbt:{type:10,value:nbt}}:{})}))};
}
const shaft=(x:number):Entry=>[[x,0,0],'shaft',{axis:'x'}];
function stressOf(bp:Blueprint){
  const data=kineticNetworks(bp),group=data.byBlock.get(bp.blocks[0])!,power=networkPower(bp,group,()=>0);
  const result=propagate(bp,power.known.map(s=>({node:s.node,speed:s.speed!})));
  return networkStress(bp,group,result,power.sources);
}

test('capacity is SU/RPM × generated speed and stress is impact × speed, as KineticNetwork sums them',()=>{
  // Creative motor at 64 RPM driving two presses (8 SU/RPM each) through shafts.
  const motor:Entry=[[0,0,0],'creative_motor',{facing:'east'},{ScrollValue:{type:3,value:64}}];
  const press=(x:number):Entry=>[[x,0,0],'mechanical_press',{facing:'east'}];
  const s=stressOf(scene(motor,shaft(1),press(2),shaft(3),press(4)));
  assert.equal(s.capacity,16384*64);assert.equal(s.stress,2*8*64);assert.equal(s.consumers,2);assert.equal(s.overstressed,false);
  assert.match(stressLabel(s),/1,024 SU \/ 1,048,576 SU/);
});

test('a water wheel (32 SU/RPM at 8 RPM) is overstressed by enough machines; hand cranks are left uncounted',()=>{
  const wheel:Entry=[[0,0,0],'water_wheel',{facing:'east'},{FlowScore:{type:3,value:1}}];
  const fans=Array.from({length:20},(_,i):Entry=>[[i+1,0,0],'shaft',{axis:'x'}]);
  const bp=scene(wheel,...fans,[[21,0,0],'mechanical_press',{facing:'east'}],[[22,0,0],'mechanical_press',{facing:'east'}],
    [[23,0,0],'mechanical_press',{facing:'east'}],[[24,0,0],'mechanical_press',{facing:'east'}],[[25,0,0],'mechanical_press',{facing:'east'}]);
  const s=stressOf(bp);
  assert.equal(s.capacity,256);assert.equal(s.stress,5*8*8);assert.equal(s.overstressed,true);
  assert.match(stressLabel(s),/过载/);
  const crank=scene([[0,0,0],'hand_crank',{facing:'east'}],shaft(1));
  const g=kineticNetworks(crank).byBlock.get(crank.blocks[0])!,p=networkPower(crank,g,()=>0);
  assert.equal(sourceCapacity(crank,p.sources[0]),undefined);
});

test('a virtual motor reports the demand of the simulated network without a capacity',()=>{
  const bp=scene(shaft(0),[[1,0,0],'mechanical_press',{facing:'east'}]);
  const data=kineticNetworks(bp),group=data.byBlock.get(bp.blocks[0])!;
  const r=simulateSpeeds(bp,group,bp.blocks[0],128)!;
  const s=networkStress(bp,group,r,[]);
  assert.equal(s.capacity,undefined);assert.equal(s.stress,8*128);assert.equal(s.overstressed,false);
});

test('a network without a source reports its need per RPM; valve handles join like hand cranks',()=>{
  const press=(x:number):Entry=>[[x,0,0],'mechanical_press',{facing:'east'}];
  const bp=scene(shaft(0),press(1),shaft(2),press(3));
  const data=kineticNetworks(bp),group=data.byBlock.get(bp.blocks[0])!;
  const need=stressNeed(bp,group,group.nodes[0]);
  assert.deepEqual(need,{perRpm:16,at256:4096,consumers:2,uniform:true,conflicts:0});
  assert.match(stressNeedLabel(need),/16 SU\/RPM（全网同速）[\s\S]*4,096 SU/);
  // ValveHandleBlock extends HandCrankBlock: one shaft port behind its facing, a use-dependent source.
  const valve=scene([[0,0,0],'copper_valve_handle',{facing:'west'}],shaft(1),[[2,0,0],'red_valve_handle',{facing:'east'}]);
  const v=kineticNetworks(valve);
  assert.equal(v.unknown.size,0);
  assert.equal(v.byBlock.get(valve.blocks[0]),v.byBlock.get(valve.blocks[1]));
  const p=networkPower(valve,v.byBlock.get(valve.blocks[0])!,()=>0);
  assert.equal(p.sources.length,2);assert.match(p.sources[0].note,/阀门手轮/);
});

test('固定调速支路不随参考轴等比增长，即使设为 1 RPM',()=>{
  const bp=scene(shaft(0),[[1,0,0],'rotation_speed_controller',{axis:'x'},{ScrollValue:{type:3,value:-1}}],
    [[1,1,0],'large_cogwheel',{axis:'z'}],[[1,1,1],'mechanical_press',{facing:'south'}]);
  const group=kineticNetworks(bp).byBlock.get(bp.blocks[0])!;
  const need=stressNeed(bp,group,group.nodes[0]);
  assert.equal(need.perRpm,undefined);
  assert.equal(need.at256,8);
  assert.doesNotMatch(stressNeedLabel(need),/SU\/RPM/);
});
