import assert from 'node:assert/strict';
import test from 'node:test';
import {structureActors} from '../src/structure-actors.ts';
import {transportRoutes} from '../src/transport-routes.ts';
import type {Blueprint,Block} from '../src/blueprint.ts';
import type {DynamicStructure} from '../src/dynamic-structures.ts';
const part=(x:number,z:number,state:number):Block=>({pos:[x,1,z],state});
const anchor=part(0,0,0),a=part(1,0,1),b=part(1,1,1),c=part(-1,0,1),vault=part(0,2,2),port=part(0,3,3);
const blocks=[anchor,a,b,c,vault,port];
const bp:Blueprint={name:'fixture',size:[8,8,8],entities:0,warnings:[],blocks,palette:['mechanical_bearing','mechanical_drill','item_vault','portable_storage_interface'].map(id=>({name:'create:'+id,properties:{facing:'up'}}))};
const structure:DynamicStructure={anchor,index:1,kind:'机械轴承',members:blocks.slice(1),children:[]};
const owners=new Map(structure.members.map(block=>[block,structure]));
test('preview groups equal crossings, reverses direction, and leaves unspecified motion unknown',()=>{
  const rows=(motion:string)=>structureActors(bp,structure,owners,motion);
  assert.deepEqual(rows('east').map(r=>[r.block,r.label]),[[a,'1'],[b,'1'],[c,'2']]);
  assert.equal(rows('west')[0].block,c);
  assert.ok(rows('unknown').every(r=>r.label==='?'));
  assert.notDeepEqual(rows('positive').map(r=>r.block),rows('negative').map(r=>r.block));
  assert.equal(structureActors(bp,structure,new Map([[a,structure]]),'east').length,1);
});
test('shared inventory and ports are listed only after assembly, including storage without a port',()=>{
  assert.equal(transportRoutes(bp).sharedInventories.length,0);
  const pool=transportRoutes(bp,new Map(),new Set([structure])).sharedInventories[0];
  assert.deepEqual(pool.storage,[vault]);assert.deepEqual(pool.ports,[port]);
  const isolated={...structure,members:[vault]};
  assert.deepEqual(transportRoutes(bp,new Map(),new Set([isolated])).sharedInventories[0].ports,[]);
});
