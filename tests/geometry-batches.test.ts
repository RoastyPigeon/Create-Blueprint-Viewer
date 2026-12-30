import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Matrix4,Raycaster,Vector3,InstancedMesh,MeshBasicMaterial} from 'three';
import {GeometryBatches} from '../src/geometry-batches.ts';
import {sliceBatches} from '../src/slice-display.ts';
import {Neighborhood} from '../src/neighborhood.ts';
import type {Block,Blueprint} from '../src/blueprint.ts';
const a:Block={pos:[0,0,0],state:0},b:Block={pos:[2,0,0],state:1},c:Block={pos:[4,0,0],state:0};
test('identical models share a draw batch while UV, direction, material and hidden-face rules stay separate',()=>{
 const pool=new GeometryBatches<string>(),g=new BoxGeometry(),same=g.clone(),uv=g.clone(),turned=g.clone().rotateY(Math.PI/2);uv.getAttribute('uv').setX(0,.123);
 assert.equal(pool.add(g,'m','m',[a]).reused,false);assert.equal(pool.add(same,'m','m',[b]).reused,true);assert.deepEqual(pool.entries[0].all,[a,b]);assert.equal(pool.entries[0].all[1],b);
 for(const [geo,mat,hide]of [[uv,'m',undefined],[turned,'m',undefined],[g,'other',undefined],[g,'m',[1,0,0]],[g,'m',[-1,0,0]]] as const)assert.equal(pool.add(geo,mat,mat,[c],hide&&[...hide]).reused,false);
 assert.equal(pool.entries.length,6);[g,same,uv,turned].forEach(x=>x.dispose());
});
test('merged instances retain correct block picking after slice changes and manual hide',()=>{
 const pool=new GeometryBatches<string>(),g=new BoxGeometry(.9,.9,.9);g.translate(.5,.5,.5);pool.add(g,'m','m',[a]);pool.add(g.clone(),'m','m',[b,c]);
 const world=new Neighborhood({name:'generated',size:[6,2,2],blocks:[a,b,c],palette:[{name:'minecraft:stone',properties:{}},{name:'minecraft:andesite',properties:{}}],entities:0,warnings:[]} as Blueprint),material=new MeshBasicMaterial(),mesh=new InstancedMesh(g,material,3),matrix=new Matrix4(),ray=new Raycaster();
 for(const [slice,hidden,expected]of [[{axis:0,layer:4,mode:'all'},new Set<Block>(),[a,b,c]],[{axis:0,layer:2,mode:'below'},new Set<Block>(),[a,b]],[{axis:0,layer:2,mode:'single'},new Set<Block>(),[b]],[{axis:0,layer:4,mode:'all'},new Set([b]),[a,c]]] as const){
  const shown=sliceBatches(pool.entries[0].all,slice,hidden,world).solid;assert.deepEqual(shown,expected);mesh.count=shown.length;shown.forEach((block,i)=>mesh.setMatrixAt(i,matrix.makeTranslation(...block.pos)));mesh.computeBoundingSphere();mesh.updateMatrixWorld();
  for(const block of [a,b,c]){ray.set(new Vector3(block.pos[0]+.5,.5,4),new Vector3(0,0,-1));const hit=ray.intersectObject(mesh)[0];assert.equal(hit?shown[hit.instanceId!]:undefined,expected.includes(block as never)?block:undefined);}
 }
 mesh.dispose();material.dispose();g.dispose();
});
