import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Block,Blueprint,State} from '../src/blueprint.ts';
import {KineticOverlay} from '../src/kinetic-overlay.ts';
import {collectIssues} from '../src/issue-list.ts';
import {togetherRoute} from '../src/kinetic-transport-view.ts';
import {SelectionHighlight} from '../src/selection-highlight.ts';

type Entry=[Block['pos'],string,Record<string,string>];
function scene(...entries:Entry[]):Blueprint{
  return {name:'成组点选测试',size:[40,20,20],entities:0,warnings:[],
    palette:entries.map(([,id,properties]):State=>({name:id.includes(':')?id:'create:'+id,properties})),
    blocks:entries.map(([pos],state)=>({pos,state}))} as Blueprint;
}
const slice={axis:1,mode:'all' as const,layer:0};
const saw=(x:number,z=0):Entry=>[[x,0,z],'mechanical_saw',{facing:'up',axis_along_first:'false'}];

test('点任意一台合并的动力锯，都得到整组；单台没有组',()=>{
  const bp=scene(saw(0),saw(1),saw(2),saw(9)),o=new KineticOverlay();
  o.mode='efficiency';o.update(bp,true,undefined,slice,new Set());
  for(const b of bp.blocks.slice(0,3))assert.deepEqual(new Set(o.efficiencyGroup(b)),new Set(bp.blocks.slice(0,3)));
  assert.deepEqual(o.efficiencyGroup(bp.blocks[3]),[]);
  o.mode='power';assert.deepEqual(o.efficiencyGroup(bp.blocks[0]),[]);
});

test('效率模式点一台后，只有它那一组不压暗；点列表里的网络则是整个网络',()=>{
  const bp=scene(saw(0),saw(1),saw(9)),o=new KineticOverlay();
  o.mode='efficiency';
  assert.equal(o.update(bp,true,undefined,slice,new Set())!.size,3);
  assert.deepEqual(new Set(o.update(bp,true,bp.blocks[0],slice,new Set())),new Set(bp.blocks.slice(0,2)));
  assert.deepEqual(new Set(o.update(bp,true,bp.blocks[2],slice,new Set())),new Set([bp.blocks[2]]));
  o.focusGroup=[bp.blocks[0],bp.blocks[2]];
  assert.deepEqual(new Set(o.update(bp,true,bp.blocks[0],slice,new Set())),new Set([bp.blocks[0],bp.blocks[2]]));
});

test('没有动力源的网，问题里带上网里的每台机器',()=>{
  const press=(x:number):Entry=>[[x,0,0],'mechanical_press',{facing:'east'}];
  const bp=scene(press(0),press(1),press(2),[[3,0,0],'shaft',{axis:'x'}]),o=new KineticOverlay();
  o.update(bp,true,undefined,slice,new Set());
  const issue=collectIssues(o,bp,b=>bp.palette[b.state].name).find(i=>/3 台机器，但没有动力源/.test(i.text))!;
  assert.deepEqual(new Set(issue.blocks),new Set(bp.blocks.slice(0,3)));
});

test('一起点选的物流元件：各自的走线都显示，选中整组时显示整个网络',()=>{
  const chute=(y:number,x:number):Entry=>[[x,y,0],'chute',{facing:'down'}];
  const chest=(y:number,x:number):Entry=>[[x,y,0],'minecraft:barrel',{facing:'up',open:'false'}];
  const col=(x:number)=>[chest(4,x),chute(3,x),chute(2,x),chest(1,x)];
  const bp=scene(...col(0),...col(5),...col(10)),o=new KineticOverlay();
  o.mode='transport';o.update(bp,true,undefined,slice,new Set());
  const graph=o.transport!,idx=(i:number)=>graph.byBlock.get(bp.blocks[i])!;
  assert.equal(new Set([idx(1),idx(5),idx(9)]).size,3);
  const r=togetherRoute(graph,[bp.blocks[1],bp.blocks[5]]);
  assert.ok(r.members.has(bp.blocks[2])&&r.members.has(bp.blocks[6])&&!r.members.has(bp.blocks[9]));
  o.focusGroup=[bp.blocks[1],bp.blocks[5]];
  o.update(bp,true,bp.blocks[1],slice,new Set());
  assert.ok(o.transportMembers!.has(bp.blocks[5])&&!o.transportMembers!.has(bp.blocks[9]));
  assert.deepEqual(o.transportGroups,new Set([idx(1),idx(5)]));
  o.focusGroup=[];o.update(bp,true,bp.blocks[1],slice,new Set());
  assert.ok(!o.transportMembers!.has(bp.blocks[5]));
  const all=bp.blocks.filter(b=>graph.byBlock.get(b)===idx(1)),whole=togetherRoute(graph,all);
  assert.equal(whole.edges.size,graph.groups[idx(1)].length);
});

test('整组轮廓把相邻方块并成一圈，清空后不再画',()=>{
  const bp=scene(saw(0),saw(1)),s=new SelectionHighlight();
  s.selectBlocks(bp.blocks);assert.ok(s.visible);assert.equal(s.outline.bodyCount,2);
  s.selectBlocks([]);assert.ok(!s.visible);assert.ok(s.outline.empty);
});
