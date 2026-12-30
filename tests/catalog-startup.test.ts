import test from 'node:test';import assert from 'node:assert/strict';import {viewerShell} from '../src/viewer-shell.ts';import {mkdtemp,writeFile} from 'node:fs/promises';import path from 'node:path';import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';import {loadCatalog} from '../src/resource-catalog.ts';
test('actual initial resource selector loads local catalog without treating its placeholder as a profile or loading jars',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'catalog-startup-')),profiles=['mc1201','mc1211'].map(id=>({id,version:id,schematicsDirectory:dir,resources:[{name:id,path:path.join(dir,id+'.jar')}]}));
 for(const p of profiles)await writeFile(p.resources[0].path,'fixture');const server=createApp({profiles},4202);await new Promise<void>(r=>server.listen(4202,'127.0.0.1',r));
 const originalFetch=globalThis.fetch,documentDescriptor=Object.getOwnPropertyDescriptor(globalThis,'document'),requests:string[]=[];
 Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelector:()=>null}});
 globalThis.fetch=async(input,init)=>{requests.push(String(input));return originalFetch(new URL(String(input),'http://127.0.0.1:4202'),init)};
 try{
  const option=viewerShell.match(/<select id="preset"[^>]*>\s*<option([^>]*)>([^<]*)<\/option>/)!;assert.ok(option);
  // HTML option.value defaults to its text when no explicit value exists.
  const initialValue=option[1].match(/value="([^"]*)"/)?.[1]??option[2];
  const catalog=await loadCatalog(initialValue);assert.equal(catalog.id,'mc1211');assert.equal(catalog.profiles.length,2);assert.deepEqual(requests,['/api/catalog?default=latest']);
  const next=await loadCatalog('mc1201');assert.equal(next.id,'mc1201');assert.match(next.resources[0].urls[0],/profile=mc1201$/);assert.ok(requests.every(r=>r.startsWith('/api/catalog')));
  const rev=next.resources[0].revision;
  assert.ok(rev);
  await writeFile(profiles[0].resources[0].path,'updated fixture');
  assert.notEqual((await loadCatalog('mc1201')).resources[0].revision,rev);
  assert.equal((await loadCatalog('mc1211')).resources[0].revision,catalog.resources[0].revision);
  await assert.rejects(loadCatalog('missing'));assert.equal((await loadCatalog()).id,'mc1211');
 }finally{globalThis.fetch=originalFetch;if(documentDescriptor)Object.defineProperty(globalThis,'document',documentDescriptor);else Reflect.deleteProperty(globalThis,'document');await new Promise<void>(r=>server.close(()=>r()));}
});
