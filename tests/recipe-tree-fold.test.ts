// [测] 配方树（计算）、配方树的机器数量
// 查: 规则算错 | 纯逻辑 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {strToU8} from 'fflate';
import {Tags,itemTagPath,fluidTagPath} from '../src/tags.ts';
import {RecipeIndex,stackKey} from '../src/recipe-index.ts';
import {buildTree,foldTree,packOf,treeTotals,type TreeSource,type TreePrefs,type TreeNode} from '../src/recipe-tree.ts';
import {machineCounts,machineNeeds,runsPerMachine} from '../src/recipe-rates.ts';
import {amountText} from '../src/kinetic-efficiency-view.ts';

const json = (v:unknown) => strToU8(JSON.stringify(v));
function world() {
  const recipes:Record<string,unknown> = {
    'x:stripped': {type:'create:cutting', ingredients:[{item:'minecraft:oak_log'}], results:[{id:'minecraft:stripped_oak_log'}, {id:'create:bark', chance:0.5}]},
    'x:planks': {type:'create:cutting', ingredients:[{item:'minecraft:stripped_oak_log'}], results:[{id:'minecraft:oak_planks', count:6}]},
    'x:stick': {type:'minecraft:crafting_shaped', pattern:['#','#'], key:{'#':{tag:'minecraft:planks'}}, result:{id:'minecraft:stick', count:4}},
    'x:oak_stick': {type:'minecraft:crafting_shaped', pattern:['#','#'], key:{'#':{item:'minecraft:oak_planks'}}, result:{id:'minecraft:stick', count:4}},
    'x:ladder': {type:'minecraft:crafting_shaped', pattern:['S S','SSS','S S'], key:{S:{item:'minecraft:stick'}}, result:{id:'minecraft:ladder', count:3}},
    'x:sheet': {type:'create:pressing', ingredients:[{item:'minecraft:iron_ingot'}], results:[{id:'create:iron_sheet'}]},
  };
  const files = new Map(Object.entries(recipes).map(([id, r]) => { const [ns, path] = id.split(':'); return ['data/'+ns+'/recipe/'+path+'.json', json(r)] as [string,Uint8Array]; }));
  const itemTags = new Tags(itemTagPath);
  itemTags.add({'data/minecraft/tags/item/planks.json':json({values:['minecraft:birch_planks','minecraft:oak_planks']})});
  const index = RecipeIndex.build(files as any, itemTags, new Tags(fluidTagPath));
  const src:TreeSource = {sources:k => index.sources(k), members:(tag, fluid) => [...(fluid ? index.fluidTags : index.itemTags).members(tag)].map(id => stackKey({id, fluid})), uses:k => index.useCount(k)};
  return src;
}
const picks = (local:Record<string,string>):TreePrefs => ({local:k => local[k], saved:() => undefined, blueprint:new Set(), marks:new Set()});
const ladderPicks = {'minecraft:stick':'x:stick', '#minecraft:planks':'minecraft:oak_planks'};
const find = (n:TreeNode, key:string):TreeNode|undefined => n.key === key ? n : n.children.map(c => find(c, key)).find(Boolean);
const keys = (n:TreeNode) => n.children.map(c => c.key);

test('folding a run shows what goes in and what comes out; totals stay the same', () => {
  const src = world(), real = buildTree(src, 'minecraft:ladder', 1, picks(ladderPicks));
  const stick = find(real, 'minecraft:stick')!;
  assert.deepEqual(keys(find(real, 'minecraft:oak_planks')!), ['minecraft:stripped_oak_log']);
  const shown = foldTree(real, p => p === stick.path ? '' : undefined);
  const folded = find(shown, 'minecraft:stick')!;
  assert.deepEqual(folded.fold!.steps.map(s => s.key), ['minecraft:stick','minecraft:oak_planks','minecraft:stripped_oak_log']);
  assert.deepEqual(keys(folded), ['minecraft:oak_log']);
  assert.equal(folded.children[0].amount, find(real, 'minecraft:oak_log')!.amount);
  // The bark from stripping shows on the folded node.
  assert.deepEqual(folded.byproducts.map(b => b.key), ['create:bark']);
  assert.equal(folded.fold!.name, undefined);
  // Nothing folded: the very same tree back.
  assert.equal(foldTree(real, () => undefined), real);
  // Totals are summed on the real tree, unchanged.
  assert.deepEqual(treeTotals(real).inputs, [{key:'minecraft:oak_log', amount:1, stop:'raw'}]);
});

test('a node folded on its own stays a separate input of the bigger fold, with its own insides', () => {
  const src = world(), real = buildTree(src, 'minecraft:ladder', 1, picks(ladderPicks));
  const stick = find(real, 'minecraft:stick')!, planks = find(real, 'minecraft:oak_planks')!;
  const shown = foldTree(real, p => p === stick.path ? '' : p === planks.path ? '木板线' : undefined);
  const outer = find(shown, 'minecraft:stick')!;
  assert.deepEqual(outer.fold!.steps.map(s => s.key), ['minecraft:stick']);
  assert.deepEqual(keys(outer), ['minecraft:oak_planks']);
  const inner = outer.children[0];
  assert.equal(inner.fold!.name, '木板线'); assert.deepEqual(keys(inner), ['minecraft:oak_log']);
});

test('leaves of the same item inside a fold are one input', () => {
  const src = world(), real = buildTree(src, 'minecraft:ladder', 1, picks(ladderPicks));
  // Ladder folded at the root: one log input even though the planks need it once.
  const shown = foldTree(real, p => p === real.path ? 'all' : undefined);
  assert.deepEqual(keys(shown), ['minecraft:oak_log']);
  assert.equal(shown.fold!.steps.length, 4);
});

test('a 工序包 keeps the picks of the run and rebuilds it elsewhere', () => {
  const src = world(), real = buildTree(src, 'minecraft:ladder', 1, picks(ladderPicks));
  const pack = packOf(find(real, 'minecraft:stick')!, '木棍线', 'p1');
  assert.equal(pack.key, 'minecraft:stick'); assert.equal(pack.steps, 3); assert.deepEqual(pack.inputs, ['minecraft:oak_log']);
  assert.equal(pack.picks['minecraft:stick'], 'x:stick');
  assert.equal(pack.choices['#minecraft:planks'], 'minecraft:oak_planks');
  // A stick tree with nothing picked waits for a choice; with the pack's picks it opens down to the log.
  assert.equal(buildTree(src, 'minecraft:stick', 1, picks({})).stop, 'unresolved');
  const again = buildTree(src, 'minecraft:stick', 1, picks({...pack.picks, ...pack.choices}));
  assert.deepEqual(treeTotals(again).inputs.map(i => i.key), ['minecraft:oak_log']);
});

test('生产规划与效率精度统一，两台冲压机的实际极限左右分别需要两台和三台',()=>{
  const sheet=buildTree(world(),'create:iron_sheet',1,picks({}),{exact:true});
  for(const [rpm,ticks,below,expected] of [[80,27,88,'≈88.89 次/分'],[64,33,72,'≈72.73 次/分']] as const){
    assert.equal(amountText(2*20/ticks,'次','minute'),expected);
    for(const delta of [0,1]){
      const plan=machineNeeds(sheet,below+delta,rpm);
      const {whole,short,load}=machineCounts(plan.needs[0].count,2);
      assert.equal(whole,2+delta);assert.equal(short,delta);
      if(rpm===80&&delta)assert.equal(load,'2.0025');
    }
  }
  assert.equal(machineCounts(1+Number.EPSILON).whole,1);
  assert.equal(machineCounts(1e-12).whole,1);
  assert.equal(machineCounts(2.00001).load,'略高于 2');
});

test('machine counts: runs wanted ÷ what one machine does at the speed, from the efficiency timings', () => {
  const src = world();
  // Press over a belt at 256 RPM: one press every 11 ticks (measured).
  const press = runsPerMachine(src.sources('create:iron_sheet')[0], 256);
  assert.ok('perSecond' in press); assert.equal(press.perSecond, 20/11);
  const sheet = buildTree(src, 'create:iron_sheet', 1, picks({}), {exact:true});
  const plan = machineNeeds(sheet, 120, 256);
  assert.equal(plan.needs.length, 1); assert.equal(plan.needs[0].machine, 'create:mechanical_press');
  assert.ok(Math.abs(plan.needs[0].count-2/(20/11)) < 1e-9);
  // Ladder: two saws' steps on one machine kind; the hand crafting is listed as not counted.
  const ladder = buildTree(src, 'minecraft:ladder', 1, picks(ladderPicks), {exact:true});
  const lp = machineNeeds(ladder, 60, 256);
  assert.deepEqual(lp.needs.map(n => n.machine), ['create:mechanical_saw']);
  assert.deepEqual(lp.needs[0].steps.map(s => s.key).sort(), ['minecraft:oak_planks','minecraft:stripped_oak_log']);
  assert.ok(lp.skipped.every(s => s.reason.startsWith('工作台')));
  // Slower speed, more machines.
  assert.ok(machineNeeds(sheet, 120, 64).needs[0].count > plan.needs[0].count);
  // A run that never stops (mixer below 30 RPM) gives a reason, not a number.
  const mix = runsPerMachine({id:'m', type:'create:mixing', inputs:[], outputs:[], inputCertainty:'known', outputCertainty:'known', simplified:false, conditional:false, unread:[]}, 16, '1.21.1');
  assert.ok('reason' in mix);
});

test('a branch kept open inside a fold is shown expanded; the rest stays folded', () => {
  const src = world(), real = buildTree(src, 'minecraft:ladder', 1, picks(ladderPicks));
  const stick = find(real, 'minecraft:stick')!, planks = find(real, 'minecraft:oak_planks')!;
  const shown = foldTree(real, p => p === stick.path ? '' : undefined, p => p === planks.path);
  const outer = find(shown, 'minecraft:stick')!;
  assert.deepEqual(outer.fold!.steps.map(s => s.key), ['minecraft:stick']);
  const open = outer.children[0];
  assert.equal(open.key, 'minecraft:oak_planks'); assert.equal(open.kept, true); assert.equal(open.fold, undefined);
  assert.deepEqual(keys(open), ['minecraft:stripped_oak_log']);
  // Kept marks do nothing while no ancestor is folded.
  assert.equal(foldTree(real, () => undefined, p => p === planks.path), real);
});
