import {issueReader} from '../src/issue-list.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Block,Blueprint,State} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';
import {KineticOverlay} from '../src/kinetic-overlay.ts';
import {collectIssues} from '../src/issue-list.ts';

type Entry=[Block['pos'],string,Record<string,string>,Record<string,Tag>?];
function scene(...entries:Entry[]):Blueprint{
  return {name:'问题清单测试',size:[40,20,20],entities:0,warnings:[],
    palette:entries.map(([,id,properties]):State=>({name:id.includes(':')?id:'create:'+id,properties})),
    blocks:entries.map(([pos,,,nbt],state)=>({pos,state,...(nbt?{nbt:{type:10,value:nbt}}:{})}))};
}
const press=(x:number,z:number):Entry=>[[x,0,z],'mechanical_press',{facing:'east'}];

test('孤立动力件可定位，但不把独立动力网列为故障',()=>{
  const bp=scene(press(0,0),[[3,0,0],'shaft',{axis:'x'}],[[6,0,0],'creative_motor',{facing:'east'}]);
  const o=new KineticOverlay();
  const issues=collectIssues(o,bp,b=>bp.palette[b.state].name);
  const solo=issues.find(i=>i.text.includes('单独成网'))!;
  assert.equal(solo.severity,'info');
  assert.deepEqual(new Set(solo.blocks),new Set(bp.blocks.slice(0,2)));
  assert.equal(issues.find(i=>i.text.includes('创造马达'))?.blocks[0],bp.blocks[2]);
});

test('问题清单汇总过载、无动力源的机器网和找不到发送端的无线接收端，错误排在前面',()=>{
  const freq={FrequencyFirst:{type:10,value:{id:{type:8,value:'minecraft:stone'},Count:{type:1,value:1}}},FrequencyLast:{type:10,value:{}}} as Record<string,Tag>;
  const bp=scene(
    [[0,0,0],'water_wheel',{facing:'east'},{FlowScore:{type:3,value:1}}],press(1,0),press(2,0),press(3,0),press(4,0),press(5,0),
    [[0,0,4],'shaft',{axis:'x'}],press(1,4),
    [[0,0,8],'redstone_link',{facing:'up',receiver:'true',powered:'false'},freq]);
  const o=new KineticOverlay(),name=(b:Block)=>bp.palette[b.state].name;
  o.update(bp,true,undefined,{axis:1,mode:'all',layer:0},new Set());
  const issues=collectIssues(o,bp,name);
  assert.equal(issues[0].severity,'error');
  assert.match(issues[0].text,/应力过载：需要 320 SU，只有 256 SU/);
  assert.ok(issues.some(i=>i.mode==='power'&&/1 台机器，但没有动力源/.test(i.text)));
  const deaf=issues.find(i=>i.mode==='redstone'&&/接收端/.test(i.text))!;
  assert.deepEqual(deaf.blocks,[bp.blocks[8]]);
});

test('红石释放弹射置物台时，只标新增弹射落点，重选不丢，复位清除',()=>{
 const bp=scene([[4,3,5],'minecraft:lever',{face:'floor',facing:'north',powered:'true'}],
  [[4,2,5],'minecraft:cobblestone',{}],
  [[4,2,4],'weighted_ejector',{facing:'south',powered:'true'},{HorizontalDistance:{type:3,value:1},VerticalDistance:{type:3,value:0}}]);
 const o=new KineticOverlay(),read=issueReader(),issues=()=>read(o,bp,b=>bp.palette[b.state].name);
 const set=(enabled:boolean)=>{o.analysis.setSignal(bp.blocks[0],{enabled,strength:15});};
 set(true);assert.equal(issues().some(i=>i.newExits),false);
 set(false);const changed=issues();assert.deepEqual(changed.flatMap(i=>i.newExits??[]),[bp.blocks[2]]);
 assert.equal(issues(),changed);set(true);assert.equal(issues().some(i=>i.newExits),false);
 o.dispose();
});
