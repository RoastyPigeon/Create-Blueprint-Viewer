import test from 'node:test';
import assert from 'node:assert/strict';
import {Walker,walkShape} from '../src/walk-physics.ts';
import type {State} from '../src/blueprint.ts';

const stone:State={name:'minecraft:stone',properties:{}};
const slab:State={name:'minecraft:stone_slab',properties:{type:'bottom'}};
function scene(at:(x:number,y:number,z:number)=>State|undefined){
  return new Walker((x,y,z)=>{const state=at(x,y,z);return state?walkShape(state):[];});
}
test('spawn height follows slabs and requires two clear cells above the support',()=>{
  const walker=scene((x,y)=>y===0?slab:x===1&&y===2?stone:undefined);
  assert.equal(walker.landing(0,0,0)?.y,.5);
  assert.equal(walker.landing(1,0,0),undefined);
  assert.equal(walker.landing(0,1,0),undefined);
});
test('walker steps onto half slabs, stops at a full wall, and lands after jumping',()=>{
  const walker=scene((x,y)=>y===0||x===2&&y===1?stone:x===1&&y===1?slab:undefined);
  walker.spawn.copy(walker.landing(0,0,0)!);walker.reset();
  for(let i=0;i<40;i++)walker.step(.025,0,1/120);
  assert.ok(Math.abs(walker.feet.y-1.5)<.001);
  // A wall higher than the step limit cannot be climbed.
  const wall=scene((x,y)=>y===0||x===1&&y===1?stone:undefined);
  wall.spawn.copy(wall.landing(0,0,0)!);wall.reset();
  for(let i=0;i<60;i++)wall.step(.03,0,1/120);
  assert.ok(wall.feet.x<=.701);
  wall.velocity=8;wall.grounded=false;
  let peak=0;for(let i=0;i<140;i++){wall.step(0,0,1/120);peak=Math.max(peak,wall.feet.y);}
  assert.ok(peak>2);assert.ok(wall.grounded);assert.ok(Math.abs(wall.feet.y-1)<.001);
});

test('stepping up moves the body first and eases the eye to its standing height',()=>{
  const walker=scene((x,y)=>y===0?stone:x===1&&y===1?slab:undefined);
  walker.spawn.set(.69,1,.5);walker.reset();
  const before=walker.eyeY;
  walker.step(.03,0,1/120);
  assert.ok(Math.abs(walker.feet.y-1.5)<.001);
  assert.ok(Math.abs(walker.eyeY-before)<.001);
  walker.step(0,0,1/120);
  assert.ok(walker.eyeY>before&&walker.eyeY<3.12);
  for(let i=0;i<70;i++)walker.step(0,0,1/120);
  assert.ok(Math.abs(walker.eyeY-3.12)<.001);
});
