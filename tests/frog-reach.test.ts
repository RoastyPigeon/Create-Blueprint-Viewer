import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,InstancedMesh,MeshBasicMaterial} from 'three';
import {frogReach,FrogTargetOverlay} from '../src/frogport.ts';
import {Neighborhood} from '../src/neighborhood.ts';
import type {Block,Blueprint} from '../src/blueprint.ts';

test('Create placement uses the bottom centre, Euclidean distance, strict maximum and downward check',()=>{
 const origin=new Vector3(7.5,2,3.5),pos:Block['pos']=[7,2,3];
 for(const [offset,status] of [[new Vector3(3,4,0),'valid'],[new Vector3(0,5.001,0),'far'],[new Vector3(5,1,0),'far'],[new Vector3(0,-.001,0),'below']] as const){
  assert.equal(frogReach(pos,origin.clone().add(offset)).status,status);
 }
});
test('resolved target and line turn red then green when changing selection, unresolved targets stay hidden',()=>{
 const frog=(z:number,delta:number):Block=>({pos:[0,0,z],state:0,nbt:{type:10,value:{Target:{type:10,value:{Type:{type:8,value:'ChainConveyor'},RelativePos:{type:11,value:Int32Array.of(0,1,delta)},ChainPos:{type:5,value:0}}}}}});
 const far=frog(0,6),near=frog(5,1),unknown=frog(3,14);
 const bp:Blueprint={name:'test',size:[1,2,18],palette:[{name:'create:package_frogport',properties:{}},{name:'create:chain_conveyor',properties:{}}],blocks:[far,near,unknown,{pos:[0,1,6],state:1}],entities:0,warnings:[]};
 const world=new Neighborhood(bp),overlay=new FrogTargetOverlay(),slice={axis:1,layer:0,mode:'all'} as const;
 try{
  const mesh=overlay.children[0] as InstancedMesh;
  for(const [b,color] of [[far,0xff7171],[near,0x9ede73]] as const){
   overlay.update(b,world,slice,new Set());assert.ok(overlay.visible);assert.equal(mesh.count,2);assert.equal((mesh.material as MeshBasicMaterial).color.getHex(),color);
  }
  overlay.update(unknown,world,slice,new Set());assert.equal(overlay.visible,false);
 }finally{overlay.dispose();}
});
