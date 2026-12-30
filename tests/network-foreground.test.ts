import test from 'node:test';import assert from 'node:assert/strict';
import {BoxGeometry,Mesh,MeshBasicMaterial,InstancedMesh,Matrix4,Raycaster,Vector3,Scene,PerspectiveCamera,Group,type WebGLRenderer} from 'three';
import {NetworkForeground} from '../src/network-foreground.ts';import {StaticBatch} from '../src/static-batch.ts';import type {Block} from '../src/blueprint.ts';
const a:Block={pos:[0,0,0],state:0},b:Block={pos:[2,0,0],state:0},c:Block={pos:[4,0,0],state:0};
test('foreground subsets merged geometry with correct owners; ghost and hidden members stay absent',()=>{
 const geometry=new BoxGeometry(),material=new MeshBasicMaterial(),batch=new StaticBatch([a,b,c].map(block=>({geometry,position:block.pos,owner:{block}}))),mesh=new Mesh(batch.solid,material),foreground=new NetworkForeground();
 batch.update(owner=>owner.block===a?1:owner.block===b?2:0);batch.setBrightness(owner=>owner.block===a?1:.065);
 foreground.update(new Set([a,b,c]),[],[{mesh,batch}]);const selected=foreground.scene.children.find(o=>o instanceof Mesh) as Mesh;
 assert.equal(selected.geometry.getAttribute('position'),batch.solid.getAttribute('position'));assert.equal(selected.geometry.getAttribute('color'),batch.solid.getAttribute('color'));assert.equal(selected.material,material);assert.equal(selected.geometry.drawRange.count,36);
 const ray=new Raycaster();for(const block of [a,b,c]){ray.set(new Vector3(block.pos[0],0,4),new Vector3(0,0,-1));assert.equal(foreground.pick(ray),block===a?a:undefined);}
 batch.update(()=>1);foreground.update(new Set([c]),[],[{mesh,batch}]);ray.set(new Vector3(4,0,4),new Vector3(0,0,-1));assert.equal(foreground.pick(ray),c);assert.equal(batch.ownerAt(0)?.block,a);
 foreground.update(undefined,[],[{mesh,batch}]);assert.equal(foreground.pick(ray),undefined);foreground.clear();batch.dispose();geometry.dispose();material.dispose();
});
test('instanced network body can be picked through a nearer unrelated block and keeps normal material depth',()=>{
 const geometry=new BoxGeometry(),material=new MeshBasicMaterial(),source=new InstancedMesh(geometry,material,3),foreground=new NetworkForeground(),matrix=new Matrix4();
 source.setMatrixAt(0,matrix.makeTranslation(0,0,0));source.setMatrixAt(1,matrix.makeTranslation(0,0,2));const shown=[a,b];source.count=2;
 foreground.update(new Set([a]),[{mesh:source,shown}],[]);const ray=new Raycaster(new Vector3(0,0,5),new Vector3(0,0,-1));assert.equal(ray.intersectObject(source)[0].instanceId,1);assert.equal(foreground.pick(ray),a);foreground.strength=0;assert.equal(foreground.pick(ray),undefined);foreground.strength=.35;assert.equal(foreground.pick(ray),a);assert.equal(material.depthTest,true);assert.equal(material.depthWrite,true);
 const selected=foreground.scene.children.find(o=>o instanceof InstancedMesh) as InstancedMesh;
 foreground.setAppearance(.2,.4);assert.ok(Math.abs(selected.instanceColor!.getX(0)-.4)<1e-6);
 foreground.update(new Set([b]),[{mesh:source,shown}],[]);assert.ok(Math.abs(selected.instanceColor!.getX(0)-.4)<1e-6);
 foreground.setAppearance(0,.4);assert.equal(foreground.pick(ray),undefined);foreground.setAppearance(1,1);assert.equal(selected.geometry,geometry);assert.equal(selected.count,1);
 let geometryDisposed=0,materialDisposed=0;geometry.addEventListener('dispose',()=>geometryDisposed++);material.addEventListener('dispose',()=>materialDisposed++);
 foreground.update(new Set([b]),[{mesh:source,shown}],[]);assert.equal(foreground.pick(ray),b);
 foreground.update(new Set([a]),[{mesh:source,shown:[b]}],[]);assert.equal(foreground.pick(ray),undefined);
 foreground.clear();assert.equal(geometryDisposed,0);assert.equal(materialDisposed,0);source.dispose();geometry.dispose();material.dispose();
});
test('foreground clears depth once after base/ghost image, then repaints outlines and restores renderer state on errors',()=>{
 const geometry=new BoxGeometry(),material=new MeshBasicMaterial(),source=new InstancedMesh(geometry,material,1),foreground=new NetworkForeground();source.setMatrixAt(0,new Matrix4());foreground.update(new Set([a]),[{mesh:source,shown:[a]}],[]);
 const base=new Scene(),camera=new PerspectiveCamera(),solid=new Group(),hidden=new Group(),annotations=new Group(),floor=new Mesh(geometry,material);hidden.visible=false;base.add(solid,hidden,floor,annotations);const calls:string[]=[];
 const renderer={autoClear:true,clearDepth(){calls.push('depth');},render(scene:Scene){assert.equal(this.autoClear,false);calls.push(scene===foreground.scene?'network':'outlines');if(scene!==foreground.scene){assert.equal(scene,annotations);assert.equal(scene.children.includes(floor),false);assert.equal(solid.visible,true);assert.equal(hidden.visible,false);}}} as unknown as WebGLRenderer;
 foreground.render(renderer,camera,annotations);assert.deepEqual(calls,['depth','network','outlines']);assert.equal(renderer.autoClear,true);assert.equal(solid.visible,true);assert.equal(hidden.visible,false);
 renderer.render=()=>{throw Error('test context failure');};assert.throws(()=>foreground.render(renderer,camera,annotations));assert.equal(renderer.autoClear,true);assert.equal(solid.visible,true);assert.equal(hidden.visible,false);
 foreground.update(undefined,[],[]);assert.doesNotThrow(()=>foreground.render(renderer,camera,annotations));foreground.clear();source.dispose();geometry.dispose();material.dispose();
});
