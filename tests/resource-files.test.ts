import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {ResourceFiles,readZip,inflateEntry} from '../src/resource-files.ts';
import {Resources} from '../src/resources.ts';

const text=(b:Uint8Array|undefined)=>b&&new TextDecoder().decode(b);

test('只复制要保留的压缩数据，读到时才解压，存储和压缩两种条目都能读',()=>{
  const big='x'.repeat(5000);
  const zip=zipSync({'keep/a.json':[strToU8(big),{level:9}],'keep/b.txt':[strToU8('plain'),{level:0}],'drop/c.json':strToU8('{}'),'keep/':new Uint8Array()});
  const entries=readZip(zip,name=>name.startsWith('keep/'));
  assert.deepEqual(entries.map(e=>e.name),['keep/a.json','keep/b.txt']);
  assert.ok(entries[0].data.byteLength<200,'compressed bytes are held, not the 5000-byte text');
  assert.equal(entries[0].data.buffer,entries[1].data.buffer,'kept entries share one packed buffer');
  assert.notEqual(entries[0].data.buffer,zip.buffer,'the original archive can be released');
  assert.equal(text(inflateEntry(entries[0])),big);assert.equal(text(inflateEntry(entries[1])),'plain');
  assert.throws(()=>readZip(new Uint8Array(100),()=>true));
});

test('文件表按 Map 的方式用：后放入的覆盖先放入的，keys 不解压，最近读过的留在缓存里',()=>{
  const [entry]=readZip(zipSync({'a.json':strToU8('{"v":1}')}),()=>true);
  const files=new ResourceFiles(64);
  files.set('a.json',entry);files.set('b.json',strToU8('{"v":2}'));
  assert.deepEqual([...files.keys()],['a.json','b.json']);
  assert.equal(text(files.get('a.json')),'{"v":1}');assert.equal(files.get('a.json'),files.get('a.json'));
  files.set('a.json',strToU8('{"v":3}'));assert.equal(text(files.get('a.json')),'{"v":3}');
  assert.deepEqual([...files.keys()],['a.json','b.json']);
  assert.ok(files.delete('a.json'));assert.equal(files.has('a.json'),false);assert.equal(files.size,1);
  assert.deepEqual([...files].map(([k,v])=>k+'='+text(v)),['b.json={"v":2}']);
});

test('资源包按需解压后，名称、模型和配方照常读取',async()=>{
  const json=(v:unknown)=>strToU8(JSON.stringify(v));
  const zip=zipSync({
    'assets/demo/lang/zh_cn.json':json({'block.demo.box':'箱子'}),
    'assets/demo/lang/fr_fr.json':json({'block.demo.box':'boîte'}),
    'assets/demo/models/block/box.json':json({textures:{all:'demo:block/box'}}),
    'data/demo/recipe/box.json':json({type:'create:pressing',ingredients:[{item:'demo:plate'}],results:[{id:'demo:box'}]}),
  });
  const r=new Resources();await r.add(zip.buffer as ArrayBuffer,'demo.jar');
  assert.equal(r.names['block.demo.box'],'箱子');
  assert.equal(r.files.has('assets/demo/lang/fr_fr.json'),false);
  assert.equal(r.model('demo:block/box').textures?.all,'demo:block/box');
  assert.deepEqual(r.recipes().map(x=>x.id+' '+x.outputs[0].id),['demo:box demo:box']);
});
