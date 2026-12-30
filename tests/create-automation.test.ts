import test from 'node:test';
import assert from 'node:assert/strict';
import {automationRecipes,canCompress} from '../src/create-automation.ts';
import {brewingStandRecipes,potionName,parsePotionItem} from '../src/potion-mixing.ts';
import {readRecipe} from '../src/recipe-reader.ts';
import {typeLabel,typeMethods} from '../src/recipe-book-data.ts';
import {pickableTypes} from '../src/machine-recipe-pick.ts';

const shaped = (id:string, pattern:string[], key:Record<string,string>, result:string, count=1) =>
  readRecipe(id, {type:'minecraft:crafting_shaped', pattern, key:Object.fromEntries(Object.entries(key).map(([k,v]) => [k, {item:v}])), result:{item:result, count}})!;
const shapeless = (id:string, items:string[], result:string) => readRecipe(id, {type:'minecraft:crafting_shapeless', ingredients:items.map(item => ({item})), result:{item:result}})!;
const items = ['minecraft:oak_log','minecraft:stripped_oak_log','minecraft:bucket','minecraft:water_bucket','minecraft:lava_bucket','minecraft:glass_bottle','minecraft:nether_wart','minecraft:sugar','minecraft:gunpowder','minecraft:dragon_breath','minecraft:stone','minecraft:iron_ingot','minecraft:potion'];
const has = (id:string) => items.includes(id);

test('Create automation: 2×2 and 3×3 of one item go to the press, other shapeless recipes with more than one ingredient to the mixer', () => {
  const block = shaped('minecraft:iron_block', ['###','###','###'], {'#':'minecraft:iron_ingot'}, 'minecraft:iron_block');
  const pane = shaped('minecraft:glass_pane', ['###','###'], {'#':'minecraft:glass'}, 'minecraft:glass_pane', 16);
  const dye = shapeless('minecraft:purple_dye', ['minecraft:blue_dye','minecraft:red_dye'], 'minecraft:purple_dye');
  const one = shapeless('minecraft:oak_planks', ['minecraft:oak_log'], 'minecraft:oak_planks');
  const nuggets = shapeless('x:ingot_from_nuggets', Array(9).fill('x:nugget'), 'x:ingot');
  const manual = shapeless('x:thing_manual_only', ['a:a','b:b'], 'x:thing');
  assert.ok(canCompress(block) && canCompress(nuggets) && !canCompress(pane) && !canCompress(dye));
  const out = automationRecipes({recipes:[block, pane, dye, one, nuggets, manual], fluids:[], items:[], hasItem:() => false});
  assert.deepEqual(out.map(r => r.type+' '+r.outputs[0].id).sort(), ['create:compacting minecraft:iron_block', 'create:compacting x:ingot', 'create:mixing minecraft:purple_dye']);
  assert.equal(out.find(r => r.type === 'create:compacting' && r.outputs[0].id === 'minecraft:iron_block')!.inputs.length, 9);
});

test('Create automation: spout and drain fill and empty buckets and bottles; axe stripping is manual only', () => {
  const out = automationRecipes({recipes:[], fluids:['minecraft:water','minecraft:flowing_water','minecraft:lava','create:tea'], items, hasItem:has});
  const water = out.find(r => r.id === 'create:generic_filling/minecraft/water_bucket')!;
  assert.deepEqual([water.inputs[1].options[0].id, water.inputs[1].options[0].count, water.outputs[0].id], ['minecraft:water', 1000, 'minecraft:water_bucket']);
  assert.ok(out.some(r => r.type === 'create:emptying' && r.inputs[0].options[0].id === 'minecraft:lava_bucket' && r.outputs.map(o => o.id).join() === 'minecraft:lava,minecraft:bucket'));
  assert.ok(!out.some(r => r.id.includes('tea')), 'no tea bucket item');
  const bottle = out.find(r => r.type === 'create:filling' && r.outputs[0].id === 'minecraft:potion@minecraft:water')!;
  assert.deepEqual([bottle.inputs[1].options[0].id, bottle.inputs[1].options[0].count], ['minecraft:water', 250]);
  assert.ok(out.some(r => r.type === 'create:filling' && r.outputs[0].id === 'minecraft:splash_potion@minecraft:awkward'));
  const strip = out.filter(r => r.type === 'create:axe_stripping');
  assert.deepEqual(strip.map(r => r.outputs[0].id), ['minecraft:stripped_oak_log']);
  assert.deepEqual(pickableTypes('create:mechanical_saw'), ['create:cutting','minecraft:stonecutting']);
  assert.equal(typeLabel('create:axe_stripping', {}), '斧头剥皮');
  assert.ok(pickableTypes('create:deployer').includes('create:sandpaper_polishing'));
});

test('brewing stand: potion bottles as items, 400 ticks, gunpowder for every potion', () => {
  const recipes = brewingStandRecipes(has);
  const awkward = recipes.find(r => r.outputs[0].id === 'minecraft:potion@minecraft:awkward')!;
  assert.deepEqual(awkward.inputs.map(s => s.options[0].id), ['minecraft:nether_wart', 'minecraft:potion@minecraft:water']);
  assert.equal(awkward.duration, 400);
  assert.ok(recipes.some(r => r.outputs[0].id === 'minecraft:splash_potion@minecraft:water' && r.inputs[0].options[0].id === 'minecraft:gunpowder'));
  assert.ok(recipes.some(r => r.outputs[0].id === 'minecraft:lingering_potion@minecraft:swiftness'));
  assert.equal(potionName('minecraft:splash_potion@minecraft:long_swiftness', {'item.minecraft.splash_potion.effect.swiftness':'喷溅型迅捷药水'}), '喷溅型迅捷药水（延长）');
  assert.deepEqual(typeMethods('minecraft:brewing', {'block.minecraft.brewing_stand':'酿造台'}), ['酿造台']);
  // A potion bottle in a recipe file with its potion data becomes the same entry.
  const r = readRecipe('x:y', {type:'minecraft:crafting_shapeless', ingredients:[{item:'minecraft:arrow'}], result:{id:'minecraft:potion', components:{'minecraft:potion_contents':{potion:'minecraft:healing'}}}});
  assert.equal(r?.outputs[0].id, 'minecraft:potion@minecraft:healing');
  assert.deepEqual(parsePotionItem('minecraft:lingering_potion@minecraft:poison'), {bottle:'lingering', potion:'minecraft:poison'});
});

test('potion bottle keys are items of their bottle mod, not other resources', async () => {
  const {keyMod} = await import('../src/recipe-index.ts');
  assert.equal(keyMod('minecraft:potion@minecraft:healing'), 'minecraft');
  assert.equal(keyMod('fluid:create:potion@splash/minecraft:healing'), 'create');
  assert.equal(keyMod('other:mod:thing'), 'mod');
});

test('potion bottles get their vanilla names in the book', async () => {
  const {displayName} = await import('../src/recipe-book-data.ts');
  assert.equal(displayName('minecraft:potion@minecraft:strong_swiftness', {'item.minecraft.potion.effect.swiftness':'迅捷药水'}), '迅捷药水 II');
});

test('an exported brewing table replaces the vanilla one: mods\' mixes, container conversions, fluids and colours', async () => {
  const {readBrewingTable, potionMixingRecipes, potionColor} = await import('../src/potion-mixing.ts');
  const {displayName} = await import('../src/recipe-book-data.ts');
  const table = readBrewingTable({mixes:[
    {input:'minecraft:potion@minecraft:water', ingredient:'minecraft:nether_wart', output:'minecraft:potion@minecraft:awkward'},
    {input:'minecraft:potion@minecraft:awkward', ingredient:'mod:herb', output:'minecraft:potion@mod:calm'},
    {input:'minecraft:potion@mod:calm', ingredient:'minecraft:gunpowder', output:'minecraft:splash_potion@mod:calm'},
    {input:'mod:flask@minecraft:awkward', ingredient:'mod:herb', output:'mod:flask@mod:calm'},
    {input:'mod:seed', ingredient:'mod:herb', output:'mod:sprout', count:2},
  ], colors:{'mod:calm':0x123456, 'bad':'x'}})!;
  assert.equal(table.mixes.length, 5);
  const stand = brewingStandRecipes(() => false, table.mixes);
  assert.equal(stand.length, 5, 'the table is used even when the vanilla items are unknown');
  assert.ok(stand.some(r => r.outputs[0].id === 'mod:sprout' && r.outputs[0].count === 2));
  const mixing = potionMixingRecipes(() => false, table.mixes);
  assert.deepEqual(mixing.map(r => r.outputs[0].id).sort(), ['create:potion@regular/minecraft:awkward', 'create:potion@regular/mod:calm', 'create:potion@splash/mod:calm']);
  assert.equal(mixing.find(r => r.outputs[0].id === 'create:potion@regular/minecraft:awkward')!.inputs[1].options[0].id, 'minecraft:water');
  const fill = automationRecipes({recipes:[], fluids:[], items:[], hasItem:id => id === 'minecraft:glass_bottle', brewing:table.mixes});
  assert.ok(fill.some(r => r.type === 'create:filling' && r.outputs[0].id === 'minecraft:splash_potion@mod:calm'));
  assert.equal(potionColor('mod:calm', table.colors), 0x123456);
  assert.equal(table.colors.has('bad'), false);
  assert.equal(potionName('minecraft:potion@mod:calm', {'item.minecraft.potion.effect.calm':'平静药水'}), '平静药水');
  assert.equal(displayName('mod:flask@mod:calm', {'item.mod.flask':'药瓶'}), '药瓶');
});

test('exported brewing mixes Create does not take stay at the brewing stand only', async () => {
  const {readBrewingTable, potionMixingRecipes} = await import('../src/potion-mixing.ts');
  const table = readBrewingTable({mixes:[
    {input:'minecraft:potion@minecraft:awkward', ingredient:'mod:herb', output:'minecraft:potion@mod:calm'},
    {input:'minecraft:potion@minecraft:awkward', ingredient:'mod:skull', output:'minecraft:potion@mod:dread', mixer:false},
  ], colors:{}})!;
  assert.equal(brewingStandRecipes(() => false, table.mixes).length, 2);
  assert.deepEqual(potionMixingRecipes(() => false, table.mixes).map(r => r.outputs[0].id), ['create:potion@regular/mod:calm']);
});

test('exported potion name keys: a mod potion named after another key, and _long/_strong ids marked', async () => {
  const {readBrewingTable, POTION_NAME_KEY} = await import('../src/potion-mixing.ts');
  const table = readBrewingTable({mixes:[], colors:{}, names:{'apothic_attributes:long_haste':'minecraft.haste', 'bad':3}})!;
  assert.deepEqual([...table.names], [['apothic_attributes:long_haste','minecraft.haste']]);
  const names = {'item.minecraft.potion.effect.minecraft.haste':'急迫药水', 'item.minecraft.splash_potion.effect.mana_regen_potion':'喷溅型魔力再生药水',
    [POTION_NAME_KEY+'apothic_attributes:long_haste']:'minecraft.haste'};
  assert.equal(potionName('minecraft:potion@apothic_attributes:long_haste', names), '急迫药水（延长）');
  assert.equal(potionName('minecraft:splash_potion@ars_nouveau:mana_regen_potion_strong', names), '喷溅型魔力再生药水 II');
});
