import {strict as assert} from 'node:assert';
import test from 'node:test';
import {zipSync,strToU8} from 'fflate';
import {Resources} from '../src/resources.ts';
import {cycleTicks} from '../src/processing-efficiency.ts';

test('loaded recipes follow pack overrides and instance resets, including optional and fluid results',async()=>{
  const res=new Resources();
  const pack=(files:Record<string,unknown>)=>zipSync(Object.fromEntries(Object.entries(files).map(([p,v])=>[p,strToU8(JSON.stringify(v))]))).slice().buffer;
  const path='data/example/recipes/custom.json';
  await res.add(pack({'version.json':{id:'1.20.1',world_version:3465},[path]:{type:'create:milling',processingTime:50,ingredients:[{tag:'c:ore'}],results:[{item:'example:dust',count:2,chance:.5}]}}),'base');
  const [mill]=res.recipes();assert.equal(mill.outputs[0].chance,.5);assert.equal(cycleTicks('millstone',mill,64,1),14);
  assert.equal(cycleTicks('encased_fan',mill,64,1),undefined); // Requires a site.
  assert.equal(cycleTicks('spout',mill,0,1),21);
  assert.equal(cycleTicks('item_drain',mill,0,1),29);
  await res.add(pack({[path]:{type:'create:pressing',ingredients:[],results:[{item:'example:sheet'}]}}),'override');
  assert.equal(res.recipes().length,1);assert.equal(res.recipes()[0].type,'create:pressing');
  await res.add(pack({'version.json':{id:'1.21.1',world_version:3955},'data/foo/recipe/drain.json':{type:'create:emptying',ingredients:[],results:[{id:'example:water',amount:250}]}}),'new instance');
  assert.deepEqual(res.recipes()[0].outputs,[{id:'example:water',count:250,chance:1,fluid:true}]);
  assert.equal(res.recipes().length,1);
});

test('world snapshot includes scripted additions and changes and keeps deletions after adding a mod jar',async()=>{
  const res=new Resources();
  const pack=(f:Record<string,unknown>)=>zipSync(Object.fromEntries(Object.entries(f).map(([p,v])=>[p,strToU8(JSON.stringify(v))]))).slice().buffer;
  const version={'version.json':{id:'1.20.1',world_version:3465},'blueprint-viewer/defaults.json':{}};
  const milling=(count:number)=>({type:'create:milling',processingTime:40,results:[{item:'minecraft:flint',count}]});
  const defaults={'data/test/recipes/removed.json':milling(1),'data/test/recipes/changed.json':milling(1)};
  const manifest='blueprint-viewer/recipes-v1.json';
  await res.add(pack(defaults),'original');
  await res.add(pack({...version,[manifest]:{count:2,skipped:1,source:'world'},'data/test/recipes/added.json':milling(4),'data/test/recipes/changed.json':milling(3)}),'world');
  await res.add(pack(defaults),'visual addon');
  assert.deepEqual(res.recipes().map(r=>[r.id,r.outputs[0].count]).sort(),[['test:added',4],['test:changed',3]]);
  await assert.rejects(res.add(pack({...version,[manifest]:{count:1,skipped:0,source:'world'}}),'incomplete'));
  assert.equal(res.recipes().length,2);
  await res.add(pack({...version,[manifest]:{count:0,skipped:0,source:'client'}}),'empty');
  assert.deepEqual(res.recipes(),[]);
  await res.add(pack({...version,...defaults}),'legacy');
  assert.equal(res.recipeSnapshot,undefined);
  assert.equal(res.recipes().length,2);
});
