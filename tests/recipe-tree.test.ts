// [测] 配方树（计算）、配方读取（统一格式）、配方索引、物品和流体标签
// 查: 规则算错 | 集成 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {strToU8} from 'fflate';
import {readRecipe} from '../src/recipe-reader.ts';
import {Tags,itemTagPath,fluidTagPath} from '../src/tags.ts';
import {RecipeIndex,stackKey} from '../src/recipe-index.ts';
import {buildTree,chainOf,treeTotals,rankSources,mergeVariants,sourcesFor,formatAmount,type TreeSource,type TreePrefs,type TreeNode} from '../src/recipe-tree.ts';

const json = (v:unknown) => strToU8(JSON.stringify(v));
const precision = {type:'create:sequenced_assembly', ingredient:{tag:'forge:plates/gold'}, loops:5,
  results:[{chance:120, item:'create:precision_mechanism'}, {chance:8, item:'create:golden_sheet'}, {chance:8, item:'create:andesite_alloy'},
    {chance:5, item:'create:cogwheel'}, {chance:3, item:'minecraft:gold_nugget'}, {chance:2, item:'create:shaft'}, {chance:2, item:'create:crushed_raw_gold'},
    {item:'minecraft:iron_ingot'}, {item:'minecraft:clock'}],
  sequence:[
    {type:'create:deploying', ingredients:[{item:'create:incomplete_precision_mechanism'}, {item:'create:cogwheel'}], results:[{item:'create:incomplete_precision_mechanism'}]},
    {type:'create:deploying', ingredients:[{item:'create:incomplete_precision_mechanism'}, {item:'create:large_cogwheel'}], results:[{item:'create:incomplete_precision_mechanism'}]},
    {type:'create:deploying', ingredients:[{item:'create:incomplete_precision_mechanism'}, {tag:'forge:nuggets/iron'}], results:[{item:'create:incomplete_precision_mechanism'}]}],
  transitionalItem:{item:'create:incomplete_precision_mechanism'}};

test('a list under "ingredient" is one slot of alternatives', () => {
  const r = readRecipe('minecraft:iron_nugget_from_smelting', {type:'minecraft:smelting', ingredient:[{item:'minecraft:iron_pickaxe'},{item:'minecraft:iron_sword'}], result:'minecraft:iron_nugget'})!;
  assert.equal(r.inputs.length, 1); assert.deepEqual(r.inputs[0].options.map(o => o.id), ['minecraft:iron_pickaxe','minecraft:iron_sword']);
  const shapeless = readRecipe('x', {type:'minecraft:crafting_shapeless', ingredients:[{item:'a:b'},{item:'a:c'}], result:{id:'a:d'}})!;
  assert.equal(shapeless.inputs.length, 2);
});

test('sequenced assembly: step additions times loops, result weights as chances', () => {
  const r = readRecipe('create:sequenced_assembly/precision_mechanism', precision)!;
  assert.equal(r.loops, 5);
  assert.equal(r.transitional?.id, 'create:incomplete_precision_mechanism');
  assert.deepEqual(r.sequence!.map(s => s.type), ['create:deploying','create:deploying','create:deploying']);
  assert.deepEqual(r.sequence!.map(s => s.inputs.map(sl => sl.options[0].id)), [['create:cogwheel'],['create:large_cogwheel'],['forge:nuggets/iron']]);
  // Base ingredient, then each step's addition × 5; the half-made item is no input.
  assert.deepEqual(r.inputs.map(sl => [sl.options[0].id, sl.options[0].count]), [['forge:plates/gold',1],['create:cogwheel',5],['create:large_cogwheel',5],['forge:nuggets/iron',5]]);
  assert.equal(r.outputs[0].chance, 120/150);
  assert.equal(r.outputs.at(-1)!.chance, 1/150);
  assert.deepEqual(r.unread, []);
  assert.equal(r.inputCertainty, 'known');
  // 1.21 names, no loops field: one loop.
  const track = readRecipe('t', {type:'create:sequenced_assembly', ingredient:{tag:'create:sleepers'}, results:[{id:'create:track'}],
    sequence:[{type:'create:pressing', ingredients:[{item:'create:incomplete_track'}], results:[{id:'create:incomplete_track'}]}], transitional_item:{id:'create:incomplete_track'}})!;
  assert.deepEqual(r.base!.map(sl => sl.options[0].id), ['forge:plates/gold']);
  assert.equal(track.loops, 1); assert.equal(track.inputs.length, 1); assert.equal(track.outputs[0].chance, 1); assert.deepEqual(track.unread, []);
});

test('sequenced assembly: a held item the deployer keeps is not used up', () => {
  const r = readRecipe('t', {type:'create:sequenced_assembly', ingredient:{item:'a:base'}, loops:3, results:[{item:'a:done'}], transitionalItem:{item:'a:half'},
    sequence:[
      {type:'create:deploying', ingredients:[{item:'a:half'}, {item:'a:screw'}], results:[{item:'a:half'}]},
      {type:'create:deploying', ingredients:[{item:'a:half'}, {item:'a:wrench'}], results:[{item:'a:half'}], keepHeldItem:true}]})!;
  assert.deepEqual(r.sequence!.map(st => !!st.kept), [false, true]);
  assert.deepEqual(r.inputs.map(sl => [sl.options[0].id, sl.options[0].count]), [['a:base',1],['a:screw',3]]);
  const neo = readRecipe('t', {type:'create:sequenced_assembly', ingredient:{item:'a:base'}, results:[{id:'a:done'}], transitional_item:{id:'a:half'},
    sequence:[{type:'create:deploying', ingredients:[{item:'a:half'}, {item:'a:wrench'}], results:[{id:'a:half'}], keep_held_item:true}]})!;
  assert.equal(neo.sequence![0].kept, true); assert.equal(neo.inputs.length, 1);
});

function world() {
  const recipes:Record<string,unknown> = {
    'minecraft:iron_ingot_from_raw': {type:'minecraft:smelting', ingredient:{item:'minecraft:raw_iron'}, result:{id:'minecraft:iron_ingot'}},
    'minecraft:iron_ingot_from_nuggets': {type:'minecraft:crafting_shaped', pattern:['###','###','###'], key:{'#':{item:'minecraft:iron_nugget'}}, result:{id:'minecraft:iron_ingot'}},
    'minecraft:iron_ingot_from_block': {type:'minecraft:crafting_shapeless', ingredients:[{item:'minecraft:iron_block'}], result:{id:'minecraft:iron_ingot', count:9}},
    'minecraft:iron_nugget': {type:'minecraft:crafting_shapeless', ingredients:[{item:'minecraft:iron_ingot'}], result:{id:'minecraft:iron_nugget', count:9}},
    'minecraft:iron_block': {type:'minecraft:crafting_shaped', pattern:['###','###','###'], key:{'#':{item:'minecraft:iron_ingot'}}, result:{id:'minecraft:iron_block'}},
    'create:pressing/iron': {type:'create:pressing', ingredients:[{tag:'c:ingots/iron'}], results:[{id:'create:iron_sheet'}]},
    'minecraft:raw_iron': {type:'minecraft:crafting_shapeless', ingredients:[{item:'minecraft:raw_iron_block'}], result:{id:'minecraft:raw_iron', count:9}},
    'minecraft:raw_iron_block': {type:'minecraft:crafting_shaped', pattern:['###','###','###'], key:{'#':{item:'minecraft:raw_iron'}}, result:{id:'minecraft:raw_iron_block'}},
    'minecraft:iron_pickaxe': {type:'minecraft:crafting_shaped', pattern:['###'], key:{'#':{item:'minecraft:iron_ingot'}}, result:{id:'minecraft:iron_pickaxe'}},
    'minecraft:iron_nugget_from_smelting': {type:'minecraft:smelting', ingredient:{item:'minecraft:iron_pickaxe'}, result:{id:'minecraft:iron_nugget'}},
    'minecraft:iron_nugget_from_smelting_sword': {type:'minecraft:smelting', ingredient:{item:'minecraft:iron_sword'}, result:{id:'minecraft:iron_nugget'}},
    'x:dust_from_ore': {type:'minecraft:smelting', ingredient:{item:'minecraft:redstone_ore'}, result:{id:'minecraft:redstone'}},
    'x:dust_from_flour': {type:'create:filling', ingredients:[{item:'create:cinder_flour'}, {fluid:'minecraft:water', amount:250}], results:[{id:'minecraft:redstone'}]},
    'x:dust_by_chance': {type:'create:crushing', ingredients:[{item:'minecraft:stone'}], results:[{id:'minecraft:redstone', chance:0.5}]},
    'create:crushing/raw_iron': {type:'create:crushing', ingredients:[{item:'minecraft:raw_iron'}], results:[{id:'create:crushed_raw_iron'}, {id:'create:experience_nugget', chance:0.75}]},
    // A line: log → stripped log → planks → stick (planks through a tag with two members)
    'x:stripped': {type:'create:cutting', ingredients:[{item:'minecraft:oak_log'}], results:[{id:'minecraft:stripped_oak_log'}]},
    'x:planks': {type:'create:cutting', ingredients:[{item:'minecraft:stripped_oak_log'}], results:[{id:'minecraft:oak_planks', count:6}]},
    'x:stick': {type:'minecraft:crafting_shaped', pattern:['#','#'], key:{'#':{tag:'minecraft:planks'}}, result:{id:'minecraft:stick', count:4}},
    'x:oak_stick': {type:'minecraft:crafting_shaped', pattern:['#','#'], key:{'#':{item:'minecraft:oak_planks'}}, result:{id:'minecraft:stick', count:4}},
    'x:two_sticks': {type:'minecraft:crafting_shaped', pattern:['S','T'], key:{S:{item:'minecraft:stick'}, T:{item:'minecraft:torch'}}, result:{id:'x:two_sticks'}},
    'x:torch': {type:'minecraft:crafting_shaped', pattern:['C','S'], key:{C:{item:'minecraft:coal'}, S:{item:'minecraft:stick'}}, result:{id:'minecraft:torch', count:4}},
    'x:ladder': {type:'minecraft:crafting_shaped', pattern:['S S','SSS','S S'], key:{S:{item:'minecraft:stick'}}, result:{id:'minecraft:ladder', count:3}},
  };
  const files = new Map(Object.entries(recipes).map(([id, r]) => { const [ns, path] = id.split(':'); return ['data/'+ns+'/recipe/'+path+'.json', json(r)] as [string,Uint8Array]; }));
  const itemTags = new Tags(itemTagPath);
  itemTags.add({'data/c/tags/item/ingots/iron.json':json({values:['minecraft:iron_ingot']}), 'data/minecraft/tags/item/planks.json':json({values:['minecraft:birch_planks','minecraft:oak_planks']})});
  const index = RecipeIndex.build(files as any, itemTags, new Tags(fluidTagPath));
  const src:TreeSource = {sources:k => index.sources(k), members:(tag, fluid) => [...(fluid ? index.fluidTags : index.itemTags).members(tag)].map(id => stackKey({id, fluid})), uses:k => index.useCount(k)};
  return {index, src};
}
const none:TreePrefs = {local:() => undefined, saved:() => undefined, blueprint:new Set(), marks:new Set()};
const withPicks = (local:Record<string,string>, saved:Record<string,string> = {}, extra:Partial<TreePrefs> = {}):TreePrefs => ({...none, local:k => local[k], saved:k => saved[k], ...extra});
const find = (n:TreeNode, key:string):TreeNode|undefined => n.key === key ? n : n.children.map(c => find(c, key)).find(Boolean);

test('ranking: bookmarks, then blueprint picks; uncompressing the wrong way and loops back go last', () => {
  const {src} = world();
  const ids = (p:TreePrefs) => rankSources(src, 'minecraft:iron_ingot', p).map(r => r.id);
  assert.equal(ids(none)[0], 'minecraft:iron_ingot_from_raw');
  assert.deepEqual(ids(none).slice(1).sort(), ['minecraft:iron_ingot_from_block','minecraft:iron_ingot_from_nuggets']);
  assert.equal(ids({...none, marks:new Set(['minecraft:iron_ingot_from_block']), blueprint:new Set(['minecraft:iron_ingot_from_nuggets'])})[0], 'minecraft:iron_ingot_from_block');
  assert.equal(ids({...none, blueprint:new Set(['minecraft:iron_ingot_from_nuggets'])})[0], 'minecraft:iron_ingot_from_nuggets');
  const mined = {...src, natural:(k:string) => k === 'minecraft:redstone_ore' || k === 'minecraft:stone'};
  assert.deepEqual(rankSources(mined, 'minecraft:redstone', none).map(r => r.id), ['x:dust_from_ore','x:dust_from_flour','x:dust_by_chance']);
});

test('variants: same machine and products, one slot differing, become one entry', () => {
  const {src} = world();
  const list = sourcesFor(src, 'minecraft:iron_nugget', none);
  assert.equal(list.length, 2);
  const group = list.find(r => r.variants)!;
  assert.equal(group.variants!.length, 2); assert.ok(group.id.startsWith('group:minecraft:smelting'));
  assert.deepEqual(group.inputs[0].options.map(o => o.id), ['minecraft:iron_pickaxe','minecraft:iron_sword']);
  // A bookmarked variant's input goes first.
  const marked = mergeVariants(src.sources('minecraft:iron_nugget'), {marks:new Set(['minecraft:iron_nugget_from_smelting_sword']), blueprint:new Set()});
  assert.equal(marked.find(r => r.variants)!.inputs[0].options[0].id, 'minecraft:iron_sword');
  // Different machines or products stay apart.
  assert.equal(mergeVariants(src.sources('minecraft:iron_ingot')).length, 3);
});

test('nothing is picked for the player: several ways wait; one way, bookmarks, blueprint, local and saved picks open', () => {
  const {src} = world();
  const ingot = buildTree(src, 'minecraft:iron_ingot', 1, none);
  assert.equal(ingot.stop, 'unresolved'); assert.equal(ingot.children.length, 0); assert.equal(ingot.recipes.length, 3);
  assert.deepEqual(treeTotals(ingot).inputs, [{key:'minecraft:iron_ingot', amount:1, stop:'unresolved'}]);
  // One way: opens by itself (pressing has only one).
  const sheet = buildTree(src, 'create:iron_sheet', 2, none);
  assert.equal(sheet.via, 'only'); assert.equal(sheet.crafts, 2);
  assert.equal(sheet.children[0].key, 'minecraft:iron_ingot'); assert.equal(sheet.children[0].stop, 'unresolved');
  // A one-member tag goes on as that item, without a choice.
  assert.equal(sheet.children[0].choice, undefined); assert.equal(sheet.children[0].path, 'create:iron_sheet>#c:ingots/iron');
  const pickRaw = withPicks({'minecraft:iron_ingot':'minecraft:iron_ingot_from_raw'});
  const picked = buildTree(src, 'create:iron_sheet', 2, pickRaw);
  assert.equal(find(picked, 'minecraft:iron_ingot')!.via, 'local');
  // Raw iron: only unpacked from its block, so it counts as a raw material.
  const raw = find(picked, 'minecraft:raw_iron')!;
  assert.equal(raw.stop, 'raw'); assert.equal(raw.recipes.length, 1, 'still pickable');
  assert.equal(buildTree(src, 'minecraft:iron_ingot', 1, withPicks({}, {'minecraft:iron_ingot':'minecraft:iron_ingot_from_raw'})).via, 'saved');
  assert.equal(buildTree(src, 'minecraft:iron_ingot', 1, {...none, marks:new Set(['minecraft:iron_ingot_from_nuggets'])}).via, 'mark');
  assert.equal(buildTree(src, 'minecraft:iron_ingot', 1, {...none, blueprint:new Set(['minecraft:iron_ingot_from_raw'])}).via, 'blueprint');
  // Local beats saved; "" provides it directly.
  assert.equal(buildTree(src, 'minecraft:iron_ingot', 1, withPicks({'minecraft:iron_ingot':'minecraft:iron_ingot_from_block'}, {'minecraft:iron_ingot':'minecraft:iron_ingot_from_raw'})).recipe!.id, 'minecraft:iron_ingot_from_block');
  assert.equal(buildTree(src, 'minecraft:iron_ingot', 1, withPicks({'minecraft:iron_ingot':''}, {'minecraft:iron_ingot':'minecraft:iron_ingot_from_raw'})).stop, 'provided');
  // A merged entry is picked through any of its recipes.
  const nug = buildTree(src, 'minecraft:iron_nugget', 1, withPicks({'minecraft:iron_nugget':'minecraft:iron_nugget_from_smelting_sword'}));
  assert.ok(nug.recipe!.variants); assert.equal(nug.children[0].choice!.members.length, 2);
  // Loops stop.
  const loop = buildTree(src, 'minecraft:iron_ingot', 1, withPicks({'minecraft:iron_ingot':'minecraft:iron_ingot_from_nuggets', 'minecraft:iron_nugget':'minecraft:iron_nugget'}));
  assert.equal(loop.children[0].children[0].stop, 'cycle');
});

test('whole runs, leftovers, batches and choice slots', () => {
  const {src} = world();
  const picks = withPicks({'minecraft:stick':'x:stick'});
  const ladder = buildTree(src, 'minecraft:ladder', 1, picks);
  assert.equal(ladder.crafts, 1); assert.equal(ladder.amount, 3);
  const stick = ladder.children[0];
  assert.equal(stick.amount, 7); assert.equal(stick.crafts, 2); assert.equal(stick.leftover, 1);
  // Tag of two members: the first is shown, marked as a choice.
  const planks = stick.children[0];
  assert.equal(planks.key, 'minecraft:birch_planks'); assert.equal(planks.choice!.at, 0); assert.equal(planks.choice!.tag, 'minecraft:planks');
  assert.equal(planks.amount, 4); assert.equal(planks.stop, 'raw');
  assert.deepEqual(treeTotals(ladder).leftovers, [{key:'minecraft:stick', amount:1}]);
  // Needs of the same item in several branches are merged before rounding.
  const twice = buildTree(src, 'x:two_sticks', 1, withPicks({'minecraft:stick':'x:oak_stick'}));
  assert.deepEqual(twice.children.map(c => [c.key, c.crafts]), [['minecraft:stick',1],['minecraft:torch',1]]);
  const tt = treeTotals(twice);
  assert.deepEqual(tt.steps.find(x => x.type === 'minecraft:crafting_shaped'), {type:'minecraft:crafting_shaped', crafts:3}, 'two_sticks 1 + torch 1 + one stick run (1 + 1 sticks needed, 4 made)');
  assert.deepEqual(tt.inputs, [{key:'minecraft:coal', amount:1, stop:'raw'}, {key:'minecraft:oak_log', amount:1, stop:'raw'}]);
  assert.deepEqual(tt.leftovers, [{key:'minecraft:oak_planks', amount:4}, {key:'minecraft:torch', amount:3}, {key:'minecraft:stick', amount:2}]);
  // Exact: fractions kept, nothing made beyond the need.
  const exact = buildTree(src, 'minecraft:ladder', 1, picks, {exact:true});
  assert.equal(exact.children[0].crafts, 1.75); assert.equal(exact.children[0].leftover, 0); assert.equal(exact.children[0].children[0].amount, 3.5);
  assert.deepEqual(treeTotals(exact, true).leftovers, []);
  const te = treeTotals(buildTree(src, 'x:two_sticks', 1, withPicks({'minecraft:stick':'x:oak_stick'}), {exact:true}), true);
  assert.ok(te.inputs.every(i => i.amount < 1), 'fractions of a log and a coal: '+JSON.stringify(te.inputs));
  // Batches: 2 runs of the ladder.
  assert.equal(buildTree(src, 'minecraft:ladder', 2, picks).children[0].amount, 14);
  // Pick oak: it goes down to the log in a line.
  const oak = buildTree(src, 'minecraft:ladder', 1, withPicks({'minecraft:stick':'x:stick', '#minecraft:planks':'minecraft:oak_planks'}));
  const p = find(oak, 'minecraft:oak_planks')!;
  assert.equal(p.choice!.at, 1); assert.equal(p.via, 'only'); assert.equal(p.crafts, 1); assert.equal(p.leftover, 2);
  assert.deepEqual(chainOf(p)!.map(n => n.key), ['minecraft:oak_planks','minecraft:stripped_oak_log','minecraft:oak_log']);
  // Byproducts by chance.
  const crushed = buildTree(src, 'create:crushed_raw_iron', 2, none);
  assert.deepEqual(crushed.byproducts, [{key:'create:experience_nugget', amount:1.5}]);
  assert.equal(formatAmount(1.5), '1.5'); assert.equal(formatAmount(2/3), '0.67'); assert.equal(formatAmount(1250, true), '1,250 mB');
});

test('sequenced assembly in a tree: step items × loops, runs by batches', () => {
  const files = new Map([['data/create/recipe/sequenced_assembly/precision_mechanism.json', json(precision)]]);
  const itemTags = new Tags(itemTagPath);
  itemTags.add({'data/forge/tags/item/plates/gold.json':json({values:['create:golden_sheet']}), 'data/forge/tags/item/nuggets/iron.json':json({values:['minecraft:iron_nugget']})});
  const index = RecipeIndex.build(files as any, itemTags, new Tags(fluidTagPath));
  const src:TreeSource = {sources:k => index.sources(k), members:(tag, fluid) => [...index.itemTags.members(tag)].map(id => stackKey({id, fluid})), uses:k => index.useCount(k)};
  const t = buildTree(src, 'create:precision_mechanism', 5, none);
  assert.equal(t.via, 'only'); assert.equal(t.crafts, 5); assert.equal(t.amount, 4, '5 runs at 80%');
  assert.deepEqual(t.children.map(c => [c.key, c.amount]), [['create:golden_sheet',5],['create:cogwheel',25],['create:large_cogwheel',25],['minecraft:iron_nugget',25]]);
  assert.equal(index.uses('create:large_cogwheel').length, 1, 'step items are found as uses');
});

test('choosing a specific recipe in a variant group starts on its ingredient',()=>{
 const {src}=world(),id='minecraft:iron_nugget_from_smelting_sword',key='minecraft:iron_nugget';
 for(const picks of [withPicks({[key]:id}),withPicks({},{[key]:id})]){
   const child=buildTree(src,key,1,picks).children[0];
   assert.equal(child.key,'minecraft:iron_sword');
   assert.equal(child.choice?.members.length,2);
 }
});
