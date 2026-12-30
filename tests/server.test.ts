import http from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp,staticType } from '../server.mjs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
test('local service lists only NBT and blocks writes, external origins and path escapes',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'blueprint-viewer-test-'));await writeFile(path.join(dir,'sample.nbt'),'fixture');await writeFile(path.join(dir,'private.txt'),'not exposed');
  const port=4198,server=createApp({version:'test',schematicsDirectory:dir,resources:[]},port);await new Promise<void>(r=>server.listen(port,'127.0.0.1',r));
  try {const base=`http://127.0.0.1:${port}`;const list=await(await fetch(base+'/api/catalog')).json();assert.deepEqual(list.blueprints,[{name:'sample.nbt',url:'/api/blueprint/sample.nbt?profile=instance'}]);assert.equal(await(await fetch(base+'/api/blueprint/sample.nbt')).text(),'fixture');assert.equal((await fetch(base+'/api/blueprint/private.txt')).status,404);assert.equal((await fetch(base+'/api/blueprint/..%5Cprivate.txt')).status,404);assert.equal((await fetch(base+'/api/catalog',{method:'POST'})).status,405);assert.equal((await fetch(base+'/api/catalog',{headers:{Origin:'https://example.com'}})).status,403);assert.equal(await new Promise<number>((resolve,reject)=>{http.get(base+'/api/catalog',{headers:{Host:'evil.example:4198'}},response=>{response.resume();resolve(response.statusCode!)}).on('error',reject)}),403);assert.match((await fetch(base+'/api/catalog')).headers.get('content-security-policy')!,/connect-src 'self'/)}finally{await new Promise<void>(r=>server.close(()=>r()))}
});

// Resource profile selection changes the source, not the user's game files.
test('local presets select corresponding files and reject unknown profiles and IDs',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'viewer-presets-'));await writeFile(path.join(dir,'a.jar'),'old');await writeFile(path.join(dir,'b.jar'),'new');const profiles=['a','b'].map(id=>({id,version:id,schematicsDirectory:dir,resources:[{name:id,path:path.join(dir,id+'.jar')}]})),server=createApp({profiles},4199);await new Promise<void>(r=>server.listen(4199,'127.0.0.1',r));
 try{for(const id of ['a','b']){const c=await(await fetch('http://127.0.0.1:4199/api/catalog?profile='+id)).json();assert.equal(c.id,id);assert.equal(c.profiles.length,2);assert.equal(await(await fetch('http://127.0.0.1:4199'+c.resources[0].urls[0])).text(),id==='a'?'old':'new');}assert.equal((await fetch('http://127.0.0.1:4199/api/resource/0?profile=missing')).status,404);assert.equal((await fetch('http://127.0.0.1:4199/api/resource/999?profile=a')).status,404);}finally{await new Promise<void>(r=>server.close(()=>r()));}
});

test('an unconfigured directory is empty, bad URLs are rejected and asset MIME ignores case',async()=>{
 assert.equal(staticType('icon.SVG'),'image/svg+xml');
 assert.equal(staticType('state.JSON'),'application/json; charset=utf-8');
 assert.equal(staticType('font.woff2'),'font/woff2');
 const server=createApp({},4214),base='http://127.0.0.1:4214';
 await new Promise<void>(r=>server.listen(4214,'127.0.0.1',r));
 try{
   assert.deepEqual((await (await fetch(base+'/api/catalog')).json()).blueprints,[]);
   assert.equal((await fetch(base+'/api/blueprint/a.nbt')).status,404);
   assert.equal((await fetch(base+'/%fe')).status,400);
   assert.equal((await fetch(base+'/api/catalog',{headers:{Origin:'http://LOCALHOST:4214'}})).status,200);
 }finally{server.close();}
});
