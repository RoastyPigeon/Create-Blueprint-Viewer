import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleAirLength} from '../src/slice-display.ts';
import type {Block,Slice} from '../src/blueprint.ts';

test('fan beams and arrows stop at the visible half-space on all three axes',()=>{
  const fan:Block={pos:[3,3,3],state:0};
  for(const axis of [0,1,2]){
    const along=[0,0,0];along[axis]=1;
    const length=(mode:Slice['mode'],layer:number,dir=along,hidden=new Set<Block>())=>
      visibleAirLength(fan,dir,5.25,{axis,mode,layer},hidden);
    assert.equal(length('all',0),5.25);
    assert.equal(length('all',0,along,new Set([fan])),0);
    assert.equal(length('below',2),0);
    assert.equal(length('above',4),0);
    assert.equal(length('below',5),2);
    assert.equal(length('above',1,along.map(n=>-n)),2);
    assert.equal(length('above',1),5.25);
    assert.equal(length('single',3),0);
    const across=[0,0,0];across[(axis+1)%3]=1;
    assert.equal(length('single',3,across),5.25);
    assert.equal(length('single',4,across),0);
  }
});
