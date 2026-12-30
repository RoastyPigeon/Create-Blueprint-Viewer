import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {Resources} from '../src/resources.ts';
const pack=(files:Record<string,any>)=>zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(JSON.stringify(v))]))).buffer as ArrayBuffer;
test('blue placeholders require a known registry difference; unknown errors remain ordinary missing resources',async()=>{
 const r=new Resources(),s=(name:string)=>({name,properties:{}});
 assert.equal(r.versionIssue(s('minecraft:crafter')),undefined);
 await r.add(pack({'version.json':{id:'1.20.1',world_version:3465}}),'old');
 assert.match(r.versionIssue(s('minecraft:crafter'))!,/1.20.1.*1.21.1/);
 for(const id of ['minecraft:stone','minecraft:invented','create:missing'])assert.equal(r.versionIssue(s(id)),undefined);
 await r.add(pack({'assets/minecraft/blockstates/crafter.json':{variants:{}}}),'custom');assert.equal(r.versionIssue(s('minecraft:crafter')),undefined);
});
test('changing exports within the same version replaces all prior layers, even with the same ZIP name', async () => {
 const exported = (name:string) => pack({'version.json':{id:'1.21.1',world_version:3955}, 'blueprint-viewer/defaults.json':{}, ['assets/test/models/block/'+name+'.json']:{}});
 const r=new Resources();
 assert.equal((await r.add(exported('old'),'current.zip')).replace,true);
 const extra=pack({'assets/test/models/block/addon.json':{}});
 assert.equal((await r.add(extra,'addon.jar')).replace,false);
 await r.add(extra,'addon.jar');
 assert.deepEqual(r.sources,['current.zip','addon.jar']);
 const apply=await r.prepareImport(exported('new'),'current.zip');
 await assert.rejects(r.prepareImport(pack({'blueprint-viewer/registry-v1.json':{items:1}}),'invalid.jar'));
 assert.ok(r.files.has('assets/test/models/block/old.json'));
 assert.ok(!r.files.has('assets/test/models/block/new.json'));
 assert.equal(apply().replace,true);
 assert.deepEqual(r.sources,['current.zip']);
 assert.ok(!r.files.has('assets/test/models/block/old.json'));
 assert.ok(!r.files.has('assets/test/models/block/addon.json'));
 assert.ok(r.files.has('assets/test/models/block/new.json'));
});

test('changing vanilla resources removes stale old-version and mod models and updates metadata',async()=>{
 const r=new Resources();await r.add(pack({'version.json':{id:'1.20.1',world_version:3465},'assets/minecraft/models/block/old.json':{}}),'old');
 await r.add(pack({'assets/create/models/block/old.json':{}}),'old mod');r.model('create:block/old');
 await r.add(pack({'version.json':{id:'1.21.1',world_version:3955},'assets/minecraft/blockstates/crafter.json':{variants:{}}}),'new');
 assert.equal(r.minecraftVersion,'1.21.1');assert.equal(r.dataVersion,3955);assert.equal(r.modelCache.size,0);assert.deepEqual(r.sources,['new']);assert.ok(!r.files.has('assets/create/models/block/old.json'));assert.ok(!r.files.has('assets/minecraft/models/block/old.json'));assert.equal(r.versionIssue({name:'minecraft:crafter',properties:{}}),undefined);
});

test('Create defaults follow the jar build and preserve saved properties',async()=>{
 const r=new Resources();
 const jar=(version:string)=>zipSync({'META-INF/MANIFEST.MF':strToU8('Implementation-Title: Create\r\nBuilt-On-Minecraft: 1.21.1\r\nImplementation-Version: '+version+'\r\n\r\n')}).buffer as ArrayBuffer;
 const state={name:'create:mechanical_press',properties:{}};
 await r.add(jar('6.0.10'),'renamed.jar');
 assert.equal(r.displayState(state).properties.facing,'north');
 assert.deepEqual(state.properties,{});
 assert.equal(r.displayState({...state,properties:{facing:'east'}}).properties.facing,'east');
 await r.add(jar('unknown'),'renamed.jar');
 assert.deepEqual(r.displayState(state).properties,{});
});

test('exported pack loads addon defaults, preserves saved properties and replaces the previous instance',async()=>{
 const r=new Resources();
 const id='example:machine', state={name:id,properties:{}};
 const snapshot=(defaults:Record<string,object>)=>pack({'version.json':{id:'1.21.1',world_version:3955},'blueprint-viewer/defaults.json':defaults});
 await r.add(snapshot({[id]:{facing:'west'}}),'整合包.zip');
 assert.equal(r.displayState(state).properties.facing,'west');
 assert.equal(r.displayState({name:id,properties:{facing:'east'}}).properties.facing,'east');
 await r.add(pack({'assets/example/models/block/extra.json':{}}),'补充资源.jar');
 assert.equal(r.displayState(state).properties.facing,'west');
 await assert.rejects(r.add(snapshot({[id]:{facing:42}}),'损坏.zip'));
 assert.equal(r.displayState(state).properties.facing,'west');
 assert.equal(r.exportWithoutRecipes,true,'a title-screen export has no recipe manifest');
 await r.add(snapshot({}),'另一套.zip');
 assert.deepEqual(r.displayState(state).properties,{});
 await r.add(pack({'version.json':{id:'1.21.1',world_version:3955},'blueprint-viewer/defaults.json':{},'blueprint-viewer/recipes-v1.json':{source:'world',count:0,skipped:0}}),'存档里导出.zip');
 assert.equal(r.exportWithoutRecipes,false);
 await r.add(pack({'version.json':{id:'1.20.1',world_version:3465}}),'原版.jar');
 assert.equal(r.exportWithoutRecipes,false,'plain jars are not exports');
 assert.equal(r.files.has('assets/example/models/block/extra.json'),false);
});

test('导电状态按导出实例、注册默认值与查询面读取，旧资源包不会沿用旧表',async()=>{
  const r=new Resources(),name='addon:relay',state={name,properties:{}};
  const base={'version.json':{id:'1.21.1',world_version:3955},'blueprint-viewer/defaults.json':{[name]:{open:'false'}}};
  await r.add(pack({...base,'blueprint-viewer/conduction-v1.json':{[name]:{'open=false':80,'open=true':0}}}),'实例.zip');
  assert.equal(r.conduction(state,'west'),true);
  assert.equal(r.conduction(state,'east'),false);
  assert.equal(r.conduction(state),true);
  assert.equal(r.conduction({name,properties:{open:'true'}},'west'),false);
  await r.add(pack({'assets/addon/models/block/extra.json':{}}),'外观.jar');
  assert.equal(r.conduction(state,'west'),true);
  await r.add(pack(base),'旧导出包.zip');
  assert.equal(r.conduction(state,'west'),undefined);
});

test('实心面按导出实例读取：读不到形状的状态不作答，旧资源包不会沿用旧表',async()=>{
  const r=new Resources(),name='addon:shelf',state={name,properties:{}};
  const base={'version.json':{id:'1.21.1',world_version:3955},'blueprint-viewer/defaults.json':{[name]:{open:'false'},'addon:box':{}}};
  await r.add(pack({...base,'blueprint-viewer/solid-sides-v1.json':{[name]:{'open=false':5,'open=true':0},'addon:box':-1}}),'实例.zip');
  assert.equal(r.solidSide(state,'north'),true);assert.equal(r.solidSide(state,'south'),false);
  assert.equal(r.solidSide({name,properties:{open:'true'}},'north'),false);assert.equal(r.solidSide({name:'addon:box',properties:{}},'north'),undefined);
  await r.add(pack(base),'旧导出包.zip');assert.equal(r.solidSide(state,'north'),undefined);
});

test('导出 1.4.1 起状态表只写影响结果的属性，按表里出现的属性去匹配',async()=>{
  const r=new Resources(),name='addon:panel';
  await r.add(pack({'version.json':{id:'1.21.1',world_version:3955},'blueprint-viewer/defaults.json':{[name]:{facing:'north',lit:'false',waterlogged:'false'}},
    'blueprint-viewer/solid-sides-v1.json':{[name]:{'facing=north':4,'facing=south':8}}}),'实例.zip');
  assert.equal(r.solidSide({name,properties:{lit:'true',waterlogged:'true'}},'north'),true);
  assert.equal(r.solidSide({name,properties:{facing:'south',lit:'true'}},'south'),true);
  assert.equal(r.solidSide({name,properties:{facing:'south'}},'north'),false);
});
