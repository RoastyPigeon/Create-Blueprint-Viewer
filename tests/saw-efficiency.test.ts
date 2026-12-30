import assert from 'node:assert/strict';
import test from 'node:test';
import {sawBatchTicks,sawRow} from '../src/saw-efficiency.ts';
test('256 RPM debarking includes the output phase and the ten-item batch boundary',()=>{
  for(const count of [1,8,9])assert.equal(sawBatchTicks(256,50,count),7);
  assert.equal(sawBatchTicks(-256,50,10),11);
  assert.equal(sawBatchTicks(24,50,1),66);
  assert.equal(sawBatchTicks(0,50,1),undefined);
});
test('row stops at the first gap and stays on its level',()=>{
  const saws=[0,1,2,4].map(x=>({state:0,pos:[x,3,0] as [number,number,number]}));
  assert.equal(sawRow(saws,saws[1],0).length,3);
  assert.equal(sawRow(saws,saws[1],2).length,1);
});
