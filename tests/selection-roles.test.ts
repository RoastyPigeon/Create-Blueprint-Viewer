import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Block,Blueprint,State} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';
import {KineticOverlay} from '../src/kinetic-overlay.ts';
import {selectionRoles} from '../src/selection-roles.ts';
import {example} from '../src/ponder/scenes.ts';
import {revealNetwork} from '../src/debug/focus-network.ts';
import {ITEMS,PACKAGES} from '../src/cargo-kinds.ts';

test('双端可供电的红石粉只列实际来路和去向，撤去电源后列相邻节点',()=>{
 const bp=example('diagnostic',3955),o=new KineticOverlay();
 const at=(x:number)=>bp.blocks.find(b=>b.pos.join()===x+',1,1')!;
 const read=()=>selectionRoles(o,bp,at(3),b=>bp.palette[b.state].name).find(r=>r.mode==='redstone')!.lines;
 o.ensureNetworks(bp);
 assert.match(read()[0],/^相邻红石粉 /);
 o.analysis.setSignal(at(0),{strength:8,enabled:true});
 assert.match(read()[0],/^受 .+\(2, 1, 1\) 控制/);
 assert.match(read()[1],/^信号送往 .+\(4, 1, 1\)/);
 o.analysis.setSignal(at(5),{strength:15,enabled:true});
 assert.match(read()[0],/^受 .+\(4, 1, 1\) 控制/);
 assert.match(read()[1],/^信号送往 .+\(2, 1, 1\)/);
});
test('定位问题和信息卡跳转恢复对应网络，不干扰其余隐藏组或已经匹配的筛选',()=>{
 const bp=example('transport',3465),o=new KineticOverlay(),graph=o.ensureTransport(bp);
 const chest=bp.blocks[0],drop=bp.blocks.at(-1)!;
 const id=graph.byBlock.get(chest)!+1;
 o.hiddenNetworks.transport.add(id).add(90);
 o.hiddenNetworks.fluid.add(1);
 o.transportLayer='fluids';
 revealNetwork(o,bp,'transport',[chest]);
 assert.equal(o.transportLayer,'items');
 assert.deepEqual([...o.hiddenNetworks.transport],[90]);
 assert.ok(o.hiddenNetworks.fluid.has(1));
 graph.cargo.blocks.set(chest,PACKAGES);
 revealNetwork(o,bp,'transport',[chest]);
 assert.equal(o.transportLayer,'packages');
 graph.cargo.blocks.set(drop,ITEMS);
 revealNetwork(o,bp,'transport',[drop,chest]);
 assert.equal(o.transportLayer,'all');
 revealNetwork(o,bp,'transport',[chest]);
 assert.equal(o.transportLayer,'all');
 const radio=example('interlock',3465);
 o.ensureNetworks(radio);
 const shaft=radio.blocks[0],lever=radio.blocks.find(b=>radio.palette[b.state].name==='minecraft:lever')!;
 const motorGroup=o.data!.byBlock.get(shaft)!.index,wireGroup=o.ensureRedstone(radio).byBlock.get(lever)!+1;
 o.hiddenNetworks.power.add(motorGroup).add(99);
 o.hiddenNetworks.redstone.add(wireGroup).add(99);
 revealNetwork(o,radio,'power',[shaft]);
 revealNetwork(o,radio,'redstone',[lever]);
 assert.deepEqual([...o.hiddenNetworks.power],[99]);
 assert.deepEqual([...o.hiddenNetworks.redstone],[99]);
});

type Entry=[Block['pos'],string,Record<string,string>,Record<string,Tag>?];
function scene(...entries:Entry[]):Blueprint{
  return {name:'选中卡测试',size:[20,20,20],entities:0,warnings:[],
    palette:entries.map(([,id,properties]):State=>({name:id.includes(':')?id:'create:'+id,properties})),
    blocks:entries.map(([pos,,,nbt],state)=>({pos,state,...(nbt?{nbt:{type:10,value:nbt}}:{})}))};
}

test('选中一个部件时，同时列出它在动力、红石网络中的身份，不必切换视图',()=>{
  const bp=scene([[0,0,1],'creative_motor',{facing:'east'},{ScrollValue:{type:3,value:32}}],[[1,0,1],'clutch',{axis:'x',powered:'false'}],
    [[2,0,1],'mechanical_press',{facing:'east'}],[[1,1,1],'minecraft:lever',{face:'floor',facing:'north',powered:'false'}]);
  const o=new KineticOverlay(),name=(b:Block)=>bp.palette[b.state].name;
  o.update(bp,true,undefined,{axis:1,mode:'all',layer:0},new Set());
  const roles=selectionRoles(o,bp,bp.blocks[1],name);
  const power=roles.find(r=>r.mode==='power')!,redstone=roles.find(r=>r.mode==='redstone')!;
  assert.match(power.lines.join('\n'),/第 \d+ 网 · 3 个部件/);
  assert.match(power.lines.join('\n'),/推算转速 32 RPM/);
  assert.match(power.lines.join('\n'),/应力 256 SU \/ 524,288 SU/);
  assert.match(redstone.lines[0],/受 minecraft:lever \(1, 1, 1\) 控制/);
  assert.equal(roles.some(r=>r.mode==='dynamic'),false);
});
