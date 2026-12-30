import {strict as assert} from 'node:assert';
import test from 'node:test';
import {fluidChain,fluidRoutes,pipeFaces} from '../src/fluid-routes.ts';
import {brassTunnelGroups,defaultEfficiency,efficiencyRates,rateText} from '../src/kinetic-efficiency-view.ts';
import type {Blueprint,State} from '../src/blueprint.ts';

function blueprint(parts:[[number,number,number],State,any?][]):Blueprint{
  const palette:State[]=[],blocks=parts.map(([pos,s,nbt])=>{palette.push(s);return {pos,state:palette.length-1,nbt};});
  return {name:'t',size:[16,16,16],palette,blocks,entities:0,warnings:[]};
}
const pipe=(...open:string[])=>({name:'create:fluid_pipe',properties:Object.fromEntries(['north','south','east','west','up','down'].map(d=>[d,String(open.includes(d))]))});

test('straight pipe parts open along their axis',()=>{
  assert.deepEqual(pipeFaces({name:'create:smart_fluid_pipe',properties:{face:'wall',facing:'north'}}),['down','up']);
  assert.deepEqual(pipeFaces({name:'create:smart_fluid_pipe',properties:{face:'floor',facing:'east'}}),['west','east']);
  assert.deepEqual(pipeFaces({name:'create:fluid_valve',properties:{facing:'up',axis_along_first_coordinate:'false'}}),['west','east']);
  assert.deepEqual(pipeFaces({name:'create:fluid_valve',properties:{facing:'up',axis_along_first_coordinate:'true'}}),['north','south']);
  assert.equal(pipeFaces({name:'create:belt',properties:{}}),undefined);
});

test('a pump directs the pipes on both sides; containers end the route',()=>{
  const bp=blueprint([
    [[0,0,0],{name:'create:basin',properties:{}}],
    [[1,0,0],pipe('west','east')],
    [[2,0,0],{name:'create:mechanical_pump',properties:{facing:'east'}}],
    [[3,0,0],pipe('west','east')],
    [[4,0,0],{name:'create:spout',properties:{}}],
    [[6,0,0],pipe('north')], // a lone pipe with nothing connected
  ]);
  const routes=fluidRoutes(bp),b=bp.blocks;
  assert.equal(routes.groups.length,2);
  const flows=routes.groups[0].map(e=>(e.dir>0?[e.from,e.to]:[e.to,e.from]).map(x=>x.pos[0]).join('→')).sort();
  assert.deepEqual(flows,['0→1','1→2','2→3','3→4']);
  assert.equal(routes.byBlock.get(b[0]),routes.byBlock.get(b[4]));
  assert.ok(routes.containers.has(b[0])&&routes.containers.has(b[4]));
});

test('brass tunnels side by side share one label with the mode',()=>{
  const tunnel={name:'create:brass_tunnel',properties:{axis:'z'}};
  const bp=blueprint([[[0,1,0],tunnel,{type:10,value:{ScrollValue:{type:3,value:1}}}],[[1,1,0],tunnel,{type:10,value:{ScrollValue:{type:3,value:1}}}],[[2,1,0],tunnel,{type:10,value:{ScrollValue:{type:3,value:1}}}]]);
  const groups=brassTunnelGroups(bp),g=groups.get(bp.blocks[0])!;
  assert.equal(g.size,3);assert.equal(g.mode,1);
  const [rate]=efficiencyRates(tunnel,256,defaultEfficiency,bp.blocks[0],g);
  assert.equal(rateText(rate,'second'),'强制分流 3 路 · 每入口 6.7 堆/秒 · 有出口满则等');
});

test('一个储罐接两张管网：两张都算它的，选任一侧沿流向连续；多个去向就停在罐子',()=>{
  const pump=(facing:string):State=>({name:'create:mechanical_pump',properties:{facing}}),tank:State={name:'create:fluid_tank',properties:{}},basin:State={name:'create:basin',properties:{}};
  const build=(second:boolean)=>blueprint([
    [[0,0,0],basin],[[1,0,0],pipe('west','east')],[[2,0,0],pump('east')],[[3,0,0],pipe('west','east')],[[4,0,0],tank],
    [[5,0,0],pipe('west','east')],[[6,0,0],pump('east')],[[7,0,0],pipe('west','east')],[[8,0,0],{name:'create:spout',properties:{}}],
    ...(second?[[[4,0,1],pipe('north','south')],[[4,0,2],pump('south')],[[4,0,3],pipe('north','south')],[[4,0,4],basin]] as [[number,number,number],State][]:[]),
  ]);
  let bp=build(false),r=fluidRoutes(bp);const b=()=>bp.blocks;
  assert.deepEqual([...r.attached.get(b()[4])!].sort(),[0,1]);
  for(const at of [1,4,7])assert.deepEqual([...fluidChain(r,b()[at])].sort(),[0,1],String(at));
  bp=build(true);r=fluidRoutes(bp);
  assert.equal(fluidChain(r,b()[4]).size,3);
  const first=r.byBlock.get(b()[1])!;assert.deepEqual([...fluidChain(r,b()[1])],[first]);
  assert.deepEqual([...fluidChain(r,b()[7])].sort(),[first,r.byBlock.get(b()[7])!].sort());
});
test('敞口：泵能抽到含水方块的水、能往空气里排，抽空气和对着实心方块不算',()=>{
  const pump=(facing:string):State=>({name:'create:mechanical_pump',properties:{facing}});
  const opens=(front:State|undefined,back:State|undefined)=>{
    const bp=blueprint([[[2,0,0],pump('east')],...(front?[[[3,0,0],front]]:[]) as [[number,number,number],State][],...(back?[[[1,0,0],back]]:[]) as [[number,number,number],State][]]);
    return fluidRoutes(bp).opens.map(o=>o.face+o.dir).sort();
  };
  const wet:State={name:'minecraft:oak_stairs',properties:{waterlogged:'true'}},stone:State={name:'minecraft:stone',properties:{}};
  assert.deepEqual(opens(undefined,undefined),['east1']);assert.deepEqual(opens(stone,wet),['west-1']);assert.deepEqual(opens(stone,stone),[]);
});
