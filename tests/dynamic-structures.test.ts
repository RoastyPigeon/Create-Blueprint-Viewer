import test from 'node:test';
import assert from 'node:assert/strict';
import {dynamicStructures} from '../src/dynamic-structures.ts';
import type {Block,Blueprint,State} from '../src/blueprint.ts';

function scene(anchor:string,facing:string){
  const bp:Blueprint={name:'组装边界',size:[10,10,10],blocks:[],palette:[],entities:0,warnings:[]};
  function add(pos:Block['pos'],name:string,properties:State['properties']={}){
    const block={pos,state:bp.palette.push({name,properties})-1};
    bp.blocks.push(block);return block;
  }
  const base=add([4,3,4],anchor,{facing});
  return {add,members:()=>dynamicStructures(bp).structures.find(s=>s.anchor===base)!.members};
}

for(const anchor of ['create:mechanical_bearing','create:mechanical_piston']){
  for(const size of ['small','large'])for(const axis of ['x','z']){
    test(anchor+' 携带 '+size+' 转向架，沿 '+axis+' 轴双向粘连',()=>{
      const {add,members}=scene(anchor,'up');
      const pos=(n:number):Block['pos']=>axis==='x'?[4+n,4,4]:[4,4,4+n];
      const start=add(pos(0),'minecraft:stone');
      const bogey=add(pos(1),'create:'+size+'_bogey',{axis});
      const end=add(pos(2),'minecraft:stone');
      add([5,4,5],'minecraft:stone');
      add(axis==='x'?[5,3,4]:[4,3,5],'minecraft:stone');
      assert.deepEqual(new Set(members()),new Set([start,bogey,end]));
    });
  }
}
test('普通邻块从转向架的垂直或横向非粘面经过，不拉入转向架',()=>{
  const {add,members}=scene('create:mechanical_bearing','up');
  const start=add([4,4,4],'minecraft:stone');
  add([4,5,4],'create:large_bogey',{axis:'x'});
  add([4,4,5],'create:small_bogey',{axis:'x'});
  assert.deepEqual(members(),[start]);
});
const offsets:Record<string,[number,number]>={north:[1,0],east:[0,1],south:[-1,0],west:[0,-1]};
for(const id of ['minecraft:chest','minecraft:trapped_chest'])for(const [facing,[dx,dz]] of Object.entries(offsets)){
  for(const half of ['left','right'])test(id+' '+facing+' 从 '+half+' 半箱开始',()=>{
    const {add,members}=scene('create:mechanical_bearing','up');
    const sign=half==='left'?1:-1;
    const chest=add([4,4,4],id,{facing,type:half});
    const partner=add([4+dx*sign,4,4+dz*sign],id,{facing,type:half==='left'?'right':'left'});
    add([4-dx*sign,4,4-dz*sign],id,{facing,type:'single'});
    assert.deepEqual(new Set(members()),new Set([chest,partner]));
  });
}
test('相邻单箱互不牵连，缺半箱不会凭空补块',()=>{
  for(const type of ['single','left']){
    const {add,members}=scene('create:mechanical_bearing','up');
    const chest=add([4,4,4],'minecraft:chest',{facing:'north',type});
    add(type==='single'?[5,4,4]:[3,4,4],'minecraft:chest',{facing:'north',type:'single'});
    assert.deepEqual(members(),[chest]);
  }
});

test('直接拾取缺省轴向的转向架，同时带走东西两侧，留下上方和轨道',()=>{
  const {add,members}=scene('create:mechanical_bearing','south');
  const bogey=add([4,3,5],'create:small_bogey');
  const west=add([3,3,5],'minecraft:stone'),east=add([5,3,5],'minecraft:stone');
  add([4,4,5],'minecraft:stone');add([4,2,5],'create:track');
  assert.deepEqual(new Set(members()),new Set([bogey,west,east]));
});
