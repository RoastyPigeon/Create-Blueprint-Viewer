import test from 'node:test';import assert from 'node:assert/strict';
import {BoxGeometry,Color,InstancedMesh,MeshBasicMaterial,Mesh,Raycaster,Vector3,Float32BufferAttribute,MeshLambertMaterial,ShaderLib} from 'three';
import {StaticBatch} from '../src/static-batch.ts';import {highlightTones,emphasizedBlocks,networkBrightness,tintInstances,tintEmission,withVertexColors,UNRELATED_BRIGHTNESS} from '../src/network-emphasis.ts';import type {Block} from '../src/blueprint.ts';
const a:Block={pos:[0,0,0],state:0},b:Block={pos:[2,0,0],state:0};
test('network selection keeps members full brightness, dims unrelated networks and restores on disable',()=>{
 const networks=[{id:'a',index:0,color:0xffffff,blocks:[a]},{id:'b',index:1,color:0xffffff,blocks:[b]}],all=emphasizedBlocks(networks,undefined,true),selected=emphasizedBlocks(networks,a,true);assert.equal(all?.size,2);assert.equal(networkBrightness(a,selected),1);assert.equal(networkBrightness(b,selected),UNRELATED_BRIGHTNESS);assert.equal(networkBrightness(b,emphasizedBlocks(networks,a,false)),1);
 const g=new BoxGeometry(),material=new MeshBasicMaterial(),mesh=new InstancedMesh(g,material,2);tintInstances(mesh,[a,b],selected);const color=new Color();mesh.getColorAt(1,color);assert.ok(Math.abs(color.r-UNRELATED_BRIGHTNESS)<1e-6);tintInstances(mesh,[b,a],selected);mesh.getColorAt(0,color);assert.ok(Math.abs(color.r-UNRELATED_BRIGHTNESS)<1e-6);mesh.getColorAt(1,color);assert.equal(color.r,1);tintInstances(mesh,[b,a],undefined);mesh.getColorAt(0,color);assert.equal(color.r,1);mesh.dispose();g.dispose();material.dispose();
});
test('merged geometry dims per block, shares colors with slice ghosts and keeps ray ownership and existing colors intact',()=>{
 const g=new BoxGeometry(1,1,1).translate(.5,.5,.5);g.setAttribute('color',new Float32BufferAttribute(new Float32Array(g.getAttribute('position').count*3).fill(.5),3));const batch=new StaticBatch([{geometry:g,owner:a},{geometry:g,owner:b,position:b.pos}]),material=new MeshBasicMaterial({vertexColors:true}),mesh=new Mesh(batch.solid,material),before=Array.from(batch.solid.getAttribute('position').array),uv=Array.from(batch.solid.getAttribute('uv').array);
 batch.update(()=>1);batch.setBrightness(owner=>owner===a?1:UNRELATED_BRIGHTNESS);assert.equal(batch.solid.getAttribute('color'),batch.ghost.getAttribute('color'));const colors=batch.solid.getAttribute('color'),n=g.getAttribute('position').count;assert.equal(colors.getX(0),.5);assert.ok(Math.abs(colors.getX(n)-.5*UNRELATED_BRIGHTNESS)<1e-6);
 const hit=new Raycaster(new Vector3(2.5,.5,4),new Vector3(0,0,-1)).intersectObject(mesh)[0];assert.equal(batch.ownerAt(hit.faceIndex!),b);batch.update(owner=>owner===a?1:2);assert.equal(batch.solid.drawRange.count,36);assert.equal(batch.ghost.drawRange.count,36);batch.setBrightness(undefined);assert.equal(colors.getX(n),.5);assert.deepEqual(Array.from(batch.solid.getAttribute('position').array),before);assert.deepEqual(Array.from(batch.solid.getAttribute('uv').array),uv);batch.dispose();material.dispose();g.dispose();
});

test('emissive lava follows the same per-block tint without changing base intensity or compiling duplicate hooks',()=>{const material=new MeshLambertMaterial({emissive:0xffffff}),base=material.emissiveIntensity,shader={fragmentShader:ShaderLib.lambert.fragmentShader} as any;tintEmission(material);const key=material.customProgramCacheKey();tintEmission(material);assert.equal(material.customProgramCacheKey(),key);material.onBeforeCompile(shader,{} as any);assert.equal(shader.fragmentShader.split('totalEmissiveRadiance *= vColor.rgb').length,2);assert.equal(material.emissiveIntensity,base);assert.ok(shader.fragmentShader.includes('#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )'));material.dispose();});

test('highlighted bodies interpolate between the shaded and original brightness independently',()=>{
 for(const dark of [0,.35,1]){
  const low=highlightTones({dark,bright:0}),middle=highlightTones({dark,bright:.5}),high=highlightTones({dark,bright:1});
  assert.equal(low.background,middle.background);assert.equal(low.member,low.background);assert.equal(high.member,1);
  assert.equal(low.priority,0);assert.equal(high.priority,dark);
  assert.equal(middle.member,(low.background+1)/2);
  const members=new Set([a]);assert.equal(networkBrightness(a,members,middle.background,middle.member),middle.member);
  assert.equal(networkBrightness(b,members,middle.background,middle.member),middle.background);
 }
});
test('压暗过的共用材质：之后新拼的网格带白色顶点颜色，原几何不变，仍能和没有颜色的几何合并',()=>{
 const source=new BoxGeometry(),colored=withVertexColors(source),color=colored.getAttribute('color');
 assert.ok(!source.hasAttribute('color'));assert.equal(color.count,source.getAttribute('position').count);assert.ok([...color.array].every(n=>n===1));
 assert.equal(colored.getAttribute('position'),source.getAttribute('position'));assert.equal(colored.index,source.index);
 const own=new BoxGeometry();own.setAttribute('color',new Float32BufferAttribute(new Float32Array(72).fill(.5),3));assert.equal(withVertexColors(own).getAttribute('color'),own.getAttribute('color'));
 const batch=new StaticBatch([{geometry:source,owner:{block:a}},{geometry:new BoxGeometry(),owner:{block:b}}]);batch.update(()=>1);
 batch.setBrightness(()=>1);assert.ok([...batch.solid.getAttribute('color').array].every(n=>n===1));
 assert.equal(batch.ghost.getAttribute('color'),batch.solid.getAttribute('color'));
});
