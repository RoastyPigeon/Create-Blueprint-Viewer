// [测] 效率模式里给机器选的配方
// 查: 规则算错 | 纯逻辑 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {readRecipe} from '../src/recipe-reader.ts';
import {pickableTypes,expectedOutputs,heatWarning} from '../src/machine-recipe-pick.ts';
import {defaultEfficiency,efficiencyRates,fanMediumWarning} from '../src/kinetic-efficiency-view.ts';
import type {Block,Blueprint} from '../src/blueprint.ts';

const state = (name:string, properties:Record<string,string> = {}) => ({name, properties});

test('which recipe types a machine can be given', () => {
  assert.deepEqual(pickableTypes('create:mechanical_press'), ['create:pressing','create:compacting']);
  assert.deepEqual(pickableTypes('create:crushing_wheel'), ['create:crushing','create:milling'], 'a wheel picks for its controller');
  assert.ok(pickableTypes('create:encased_fan').includes('minecraft:smelting'));
  assert.deepEqual(pickableTypes('create:mechanical_crafter'), []);
  assert.deepEqual(pickableTypes('minecraft:furnace'), []);
});

test('a chosen recipe sets the machine time and gives runs per second and expected outputs', () => {
  const block = {pos:[0,0,0], state:0} as Block;
  const r = readRecipe('create:milling/x', {type:'create:milling', processing_time:250, ingredients:[{item:'minecraft:wheat'}],
    results:[{id:'create:wheat_flour'}, {id:'create:wheat_flour', count:2, chance:0.25}, {id:'minecraft:wheat_seeds', chance:0.25}]})!;
  const plain = efficiencyRates(state('create:millstone'), 256, defaultEfficiency, block)[0];
  const picked = efficiencyRates(state('create:millstone'), 256, {...defaultEfficiency, picks:new Map([[block, r]])}, block)[0];
  assert.match(plain.detail, /研磨配方时长 100/);
  assert.match(picked.detail, /研磨配方时长 250/);
  // 256 RPM: 250 / 16 → 16 ticks of grinding + 1 → 20/17 per second
  assert.equal(picked.recipe!.runs, 20/17);
  assert.deepEqual(expectedOutputs(r).map(o => o.perRun), [1, 0.5, 0.25]);
  const mixer = readRecipe('m', {type:'create:mixing', processing_time:400, ingredients:[], results:[{id:'x:y'}]})!;
  const slow = efficiencyRates(state('create:mechanical_mixer'), 256, {...defaultEfficiency, version:'1.21.1', picks:new Map([[block, mixer]])}, block)[0];
  const normal = efficiencyRates(state('create:mechanical_mixer'), 256, {...defaultEfficiency, version:'1.21.1'}, block)[0];
  assert.ok(slow.perSecond! < normal.perSecond!, 'a longer mixing recipe is slower');
});

test('heat and fan medium checks', () => {
  const palette = [state('create:mechanical_mixer'), state('create:basin'), state('create:blaze_burner', {blaze:'kindled'}), state('create:blaze_burner', {blaze:'none'}), state('create:blaze_burner', {blaze:'smouldering'})];
  const blocks = [{pos:[0,3,0],state:0},{pos:[0,1,0],state:1},{pos:[0,0,0],state:2}] as Block[];
  const bp = {palette, blocks} as unknown as Blueprint;
  const at = (pos:number[]) => bp.blocks.find(b => b.pos.join() === pos.join());
  assert.equal(heatWarning(bp, blocks[0], 'heated', at), undefined);
  assert.match(heatWarning(bp, blocks[0], 'superheated', at)!, /烈焰蛋糕/);
  blocks[2].state = 4;
  assert.match(heatWarning(bp, blocks[0], 'heated', at)!, /闷烧/);
  blocks[2].state = 3;
  assert.match(heatWarning(bp, blocks[0], 'heated', at)!, /没有烈焰人/);
  blocks.pop();
  assert.match(heatWarning(bp, blocks[0], 'heated', at)!, /没有烈焰人燃烧室/);
  assert.equal(heatWarning(bp, blocks[0], undefined, at), undefined);
  assert.equal(fanMediumWarning('minecraft:smelting', ['blasting']), undefined, 'lava smelts');
  assert.match(fanMediumWarning('minecraft:smoking', ['blasting'])!, /烟熏/);
  assert.equal(fanMediumWarning('create:pressing', []), undefined);
});
