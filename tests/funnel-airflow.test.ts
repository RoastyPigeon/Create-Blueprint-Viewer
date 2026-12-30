import {strict as assert} from 'node:assert';
import test from 'node:test';
import {funnelBoxes,shapeDepthAlong} from '../src/collision-boxes.ts';

const along=(name:string,props:Record<string,string>,axis:number,sign:1|-1=1)=>shapeDepthAlong(funnelBoxes({name:'create:'+name,properties:props})!,axis,sign);

test('fan air passes funnels from the side and over floor funnels, but not into their mouth',()=>{
  // Belt funnel on a belt running east-west: air along the belt (x) goes through.
  assert.equal(along('brass_belt_funnel',{facing:'north',shape:'retracted'},0),undefined);
  assert.equal(along('andesite_belt_funnel',{facing:'east',shape:'pushing'},2),undefined);
  // Extended (the hood reaching over the belt) has a full-width plate across the belt and stops it.
  assert.equal(typeof along('andesite_belt_funnel',{facing:'east',shape:'extended'},2),'number');
  // Wall funnel facing east: air from the north passes, air into its face stops.
  assert.equal(along('brass_funnel',{facing:'east'},2),undefined);
  assert.equal(typeof along('brass_funnel',{facing:'east'},0,-1),'number');
  // Floor funnel is 10 px high: horizontal air passes above it, air from below stops.
  assert.equal(along('andesite_funnel',{facing:'up'},0),undefined);
  assert.equal(typeof along('andesite_funnel',{facing:'up'},1),'number');
  assert.equal(funnelBoxes({name:'create:chute',properties:{}}),undefined);
});
