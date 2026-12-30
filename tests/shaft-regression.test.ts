import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4,Vector3} from 'three';
import {componentModels} from '../src/components.ts';

test('vertical sequenced gearshift has vertical shafts regardless of horizontal casing axis',()=>{
  for(const axis of ['x','z'])for(const state of ['0','1','2','3','4','5']){
    const parts=componentModels({name:'create:sequenced_gearshift',properties:{axis,vertical:'true',state}}).filter(p=>p.model==='create:block/shaft_half');
    assert.equal(parts.length,2);
    for(const p of parts){const v=new Vector3(0,0,1).transformDirection(new Matrix4().fromArray(p.transform!));assert.ok(Math.abs(v.y)>.999,`axis=${axis} state=${state}: ${v.toArray()}`);}
  }
});
test('all bearing types have a rear half shaft in six directions',()=>{
  const vectors={east:[1,0,0],west:[-1,0,0],up:[0,1,0],down:[0,-1,0],south:[0,0,1],north:[0,0,-1]};
  for(const name of ['mechanical_bearing','windmill_bearing','clockwork_bearing'])for(const[facing,d]of Object.entries(vectors)){
    const parts=componentModels({name:`create:${name}`,properties:{facing}}).filter(p=>p.model==='create:block/shaft_half');assert.equal(parts.length,1,`${name} ${facing}`);
    const v=new Vector3(0,0,1).transformDirection(new Matrix4().fromArray(parts[0].transform!));assert.ok(v.dot(new Vector3(...d as [number,number,number]))<-.999);
  }
});
