import test from 'node:test';
import assert from 'node:assert/strict';
import {faceGeometry} from '../src/geometry.ts';
import {connectionContext,omniIndex} from '../src/connected-textures.ts';
import {Neighborhood} from '../src/neighborhood.ts';
import type {Block,Blueprint} from '../src/blueprint.ts';

const faces=Object.fromEntries(['up','down','north','south','east','west'].map(d=>[d,{texture:'#a'}]));
// Vanilla's default projection of each world face, v up.
const expect:Record<string,(p:number[])=>number[]>={down:([x,,z])=>[x,z],up:([x,,z])=>[x,1-z],north:([x,y])=>[1-x,y],south:([x,y])=>[x,y],west:([,y,z])=>[z,y],east:([,y,z])=>[1-z,y]};
test('uvlock：旋转后的每个面都按世界方向贴图；不锁定时跟着模型转',()=>{
  for(const from of [[0,0,0],[0,14,0]])for(const x of [0,90,180,270])for(const y of [0,90,180,270])for(const d of Object.keys(faces)){
    const g=faceGeometry({from,to:[16,16,16],faces},d,{model:'',x,y,uvlock:true});
    const p=g.getAttribute('position'),uv=g.getAttribute('uv'),n=g.getAttribute('normal');
    const v=[n.getX(0),n.getY(0),n.getZ(0)],w=v[1]>.9?'up':v[1]<-.9?'down':v[0]>.9?'east':v[0]<-.9?'west':v[2]>0?'south':'north';
    for(let i=0;i<4;i++){
      const [s,t]=expect[w]([p.getX(i),p.getY(i),p.getZ(i)]);
      assert.ok(Math.abs(uv.getX(i)-s)<1e-5&&Math.abs(uv.getY(i)-t)<1e-5,[x,y,d,w].join());
    }
  }
  const free=faceGeometry({from:[0,0,0],to:[16,16,16],faces},'north',{model:'',x:90,y:90}).getAttribute('uv'),lock=faceGeometry({from:[0,0,0],to:[16,16,16],faces},'north',{model:'',x:90,y:90,uvlock:true}).getAttribute('uv');
  assert.notDeepEqual([...free.array],[...lock.array]);
});
test('横放的包壳传动杆沿轴连接时，边框留在贴图的上下两边',()=>{
  const bp={name:'t',size:[4,1,1],entities:0,warnings:[],palette:[{name:'create:andesite_encased_shaft',properties:{axis:'x'}}],blocks:[0,1,2].map(x=>({pos:[x,0,0],state:0}))} as unknown as Blueprint;
  const c=connectionContext(bp.palette[0],bp.blocks[1] as Block,'south',new Neighborhood(bp));
  assert.deepEqual([c.left,c.right,c.up,c.down],[true,true,false,false]);assert.equal(omniIndex(c),24);
});
test('机壳贴住的面不连接；把机壳当作不在时，上下两节传动杆连起来',()=>{
  const bp={name:'t',size:[1,2,2],entities:0,warnings:[],palette:[{name:'create:andesite_encased_shaft',properties:{axis:'y'}},{name:'create:andesite_casing',properties:{}}],blocks:[{pos:[0,0,1],state:0},{pos:[0,1,1],state:0},{pos:[0,0,0],state:1},{pos:[0,1,0],state:1}]} as unknown as Blueprint;
  const up=(blocks:Block[])=>connectionContext(bp.palette[0],bp.blocks[0] as Block,'north',new Neighborhood({...bp,blocks})).up;
  assert.equal(up(bp.blocks),false);assert.equal(up(bp.blocks.slice(0,2)),true);
});
