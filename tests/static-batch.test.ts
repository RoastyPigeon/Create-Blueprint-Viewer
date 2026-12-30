import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,PlaneGeometry,Mesh,MeshBasicMaterial,DoubleSide,Raycaster,Vector3} from 'three';
import {StaticBatch,StaticBudget} from '../src/static-batch.ts';
import {blockDisposition,sliceBatches} from '../src/slice-display.ts';
import {Neighborhood} from '../src/neighborhood.ts';
import type {Block,Blueprint,Slice} from '../src/blueprint.ts';
const a:Block={pos:[0,0,0],state:0},b:Block={pos:[2,1,0],state:0},c:Block={pos:[4,2,0],state:0};
const bp={name:'generated',size:[6,4,2],blocks:[a,b,c],palette:[{name:'minecraft:stone',properties:{}}],entities:0,warnings:[]} as Blueprint;
test('static material batch retains geometry, UVs, normals and ray ownership through hide and all slice directions',()=>{
 const box=new BoxGeometry(.9,.9,.9).translate(.5,.5,.5),turned=box.clone().rotateY(Math.PI/2).translate(0,0,1),pieces=[{geometry:box,position:a.pos,owner:a},{geometry:turned,position:b.pos,owner:b},{geometry:box,position:c.pos,owner:c}],batch=new StaticBatch(pieces),material=new MeshBasicMaterial({side:DoubleSide}),mesh=new Mesh(batch.solid,material),world=new Neighborhood(bp),ray=new Raycaster();
 let offset=0;for(const p of pieces){for(const name of ['position','normal','uv']){const source=p.geometry.getAttribute(name),dest=batch.solid.getAttribute(name);for(let i=0;i<source.count;i++)for(let j=0;j<source.itemSize;j++){const expected=source.array[i*source.itemSize+j]+(name==='position'?p.position[j]:0);assert.ok(Math.abs(dest.array[(offset+i)*source.itemSize+j]-expected)<1e-6);}}offset+=p.geometry.getAttribute('position').count;}
 for(const axis of [0,1,2] as const)for(const mode of ['all','below','single'] as const)for(const layer of [0,1,2,4])for(const hidden of [new Set<Block>(),new Set([b])]){
  const slice:Slice={axis,mode,layer},expected=sliceBatches([a,b,c],slice,hidden,world);batch.update(block=>blockDisposition(block,slice,hidden,world));assert.equal(batch.solid.drawRange.count,expected.solid.length*36);assert.equal(batch.ghost.drawRange.count,expected.ghost.length*36);
  for(const block of [a,b,c]){ray.set(new Vector3(block.pos[0]+.5,block.pos[1]+.5,4),new Vector3(0,0,-1));const hit=ray.intersectObject(mesh)[0];assert.equal(hit?batch.ownerAt(hit.faceIndex!):undefined,expected.solid.includes(block)?block:undefined);}
 }
 batch.update(()=>0);assert.equal(batch.ownerAt(0),undefined);batch.dispose();material.dispose();box.dispose();turned.dispose();
});
test('internal faces follow neighbours without changing their saved state, including ghost and manual hide',()=>{
 const adjacent:Block={pos:[1,0,0],state:0},world=new Neighborhood({...bp,blocks:[a,adjacent]}),plane=new PlaneGeometry(1,1),batch=new StaticBatch([{geometry:plane,owner:a}]);
 for(const [slice,hidden,solid,ghost]of [[{axis:0,mode:'all',layer:0},new Set<Block>(),0,0],[{axis:0,mode:'single',layer:0},new Set<Block>(),6,0],[{axis:0,mode:'single',layer:1},new Set<Block>(),0,6],[{axis:0,mode:'all',layer:0},new Set([adjacent]),6,0],[{axis:0,mode:'single',layer:1},new Set([a]),0,0]] as const){batch.update(block=>blockDisposition(block,slice,hidden,world,[1,0,0]));assert.equal(batch.solid.drawRange.count,solid);assert.equal(batch.ghost.drawRange.count,ghost);}batch.dispose();plane.dispose();
});
test('static expansion has a shared budget and falls back without consuming capacity on rejection',()=>{
 const g=new BoxGeometry(),budget=new StaticBudget(48),p={geometry:g,owner:1};assert.equal(budget.take([p,p,p]),false);assert.equal(budget.remaining,48);assert.equal(budget.take([p,p]),true);assert.equal(budget.remaining,0);assert.equal(budget.take([p]),false);g.dispose();
});
