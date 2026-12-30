import test from 'node:test';import assert from 'node:assert/strict';import {PerspectiveCamera,Vector3} from 'three';
import {ViewMemory,blueprintViewKey,captureView,restoreCamera,clampView,validView,type ViewState} from '../src/view-memory.ts';
const state:ViewState={position:[12,8,4],target:[3,2,1],up:[0,1,0],zoom:1,slice:{axis:2,layer:15,mode:'single'},ghost:true,opacity:.78};
function storage(){const data=new Map<string,string>();return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)},data};}
test('per-content memory survives reload and resource changes without mixing blueprints; copied names need no key change',async()=>{
 const bytes=new Uint8Array([1,2,3]).buffer,key=await blueprintViewKey(bytes),other=await blueprintViewKey(new Uint8Array([1,2,4]).buffer);assert.equal(key,await blueprintViewKey(bytes.slice(0)));assert.notEqual(key,other);
 const disk=storage(),first=new ViewMemory(()=>disk);first.set(key,state);first.set(other,{...state,slice:{axis:0,mode:'below',layer:3}});const reloaded=new ViewMemory(()=>disk);assert.deepEqual(reloaded.get(key),state);assert.equal(reloaded.get(other)?.slice.layer,3);reloaded.get(key)!.position[0]=999;assert.deepEqual(reloaded.get(key),state);
 reloaded.remove(key);assert.equal(new ViewMemory(()=>disk).get(key),undefined);assert.ok(new ViewMemory(()=>disk).get(other));
});
test('camera and target restore independently of viewport size; slice clamps to blueprint bounds',()=>{
 const camera=new PerspectiveCamera(45,2,.05,1000),target=new Vector3(),controls={target,update:()=>camera.lookAt(target)};restoreCamera(state,camera,controls);assert.deepEqual(captureView(camera,controls,state.slice,state.ghost,state.opacity),state);assert.equal(camera.aspect,2);
 assert.equal(clampView(state,[18,10,20]).slice.layer,15);assert.equal(clampView(state,[18,10,5]).slice.layer,4);assert.equal(state.slice.layer,15);
});
test('damaged, invalid or unavailable browser storage cannot break viewing and memory is bounded',()=>{
 const denied=new ViewMemory(()=>{throw Error('blocked')});assert.equal(denied.persistent,false);denied.set('one',state);assert.deepEqual(denied.get('one'),state);assert.equal(denied.persistent,false);
 const disk=storage();disk.data.set('create-viewer:view-memory:v1','bad json');const recovered=new ViewMemory(()=>disk);assert.equal(recovered.get('one'),undefined);recovered.set('one',state);assert.equal(recovered.persistent,true);
 for(const bad of [{...state,position:[NaN,0,1]},{...state,target:state.position},{...state,slice:{axis:9,layer:0,mode:'all'}},{...state,opacity:2},{...state,up:[0,0,0]}])assert.equal(validView(bad),false);
 for(let i=0;i<35;i++)recovered.set('key'+i,state);const fresh=new ViewMemory(()=>disk);assert.equal(fresh.get('key4'),undefined);assert.deepEqual(fresh.get('key5'),state);assert.deepEqual(fresh.get('key34'),state);
});
