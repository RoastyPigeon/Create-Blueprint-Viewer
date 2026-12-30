import test from 'node:test';
import assert from 'node:assert/strict';
import {Neighborhood} from '../src/neighborhood.ts';
import {horizontalDisplayState} from '../src/horizontal-connections.ts';
import type {Blueprint,State} from '../src/blueprint.ts';

function scene(id:string,neighbours:string[],properties:Record<string,string>={}){
  const state={name:id,properties};
  const palette:State[]=[state,...neighbours.map(name=>({name,properties:{}}))];
  const positions:[number,number,number][]=[[1,0,1],[1,0,0],[2,0,1],[1,0,2],[0,0,1]];
  const blocks=positions.map((pos,state)=>({pos,state}));
  const bp:Blueprint={name:'test',size:[3,1,3],palette,blocks,entities:0,warnings:[]};
  return {bp,state,block:blocks[0]};
}
test('waterlogged bars meet bricks, other bars and a fan without connecting to a gate',()=>{
  const {bp,state,block}=scene('minecraft:iron_bars',['create:encased_fan','minecraft:iron_bars','minecraft:oak_fence_gate','minecraft:stone_bricks'],{west:'false',waterlogged:'true'});
  const original=structuredClone(state);
  const preview=horizontalDisplayState(state,block,new Neighborhood(bp));
  assert.deepEqual(preview.properties,{north:'true',east:'true',south:'false',west:'true',waterlogged:'true'});
  assert.deepEqual(state,original);
});
test('panes and fences use separate connection rules and keep unknown and cropped arms',()=>{
  for(const id of ['minecraft:blue_stained_glass_pane','create:brass_bars','create:framed_glass_pane']){
    const {bp,state,block}=scene(id,['minecraft:cobblestone_wall','minecraft:glass_pane','minecraft:oak_fence','mod:unknown'],{west:'true'});
    assert.deepEqual(horizontalDisplayState(state,block,new Neighborhood(bp)).properties,{north:'true',east:'true',south:'false',west:'true'});
    bp.size[0]=2;state.properties.east='false';
    assert.equal(horizontalDisplayState(state,block,new Neighborhood(bp)).properties.east,'false');
  }
  const {bp,state,block}=scene('minecraft:oak_fence',['minecraft:oak_fence_gate','minecraft:spruce_fence','minecraft:nether_brick_fence','minecraft:oak_leaves']);
  bp.palette[1].properties.facing='east';
  assert.deepEqual(horizontalDisplayState(state,block,new Neighborhood(bp)).properties,{north:'true',east:'true',south:'false',west:'false'});
  bp.palette[1].properties.facing='north';
  assert.equal(horizontalDisplayState(state,block,new Neighborhood(bp)).properties.north,'false');
});

