import test from 'node:test';
import assert from 'node:assert/strict';
import {potionMixingRecipes,potionName,potionFluidId,potionFromData,parsePotionFluid} from '../src/potion-mixing.ts';
import {fluidTexture} from '../src/fluid-icons.ts';
import {overrideLook} from '../src/redstone-triggers.ts';
import {StateEdits,nbtIds} from '../src/blueprint-edits.ts';
import {readRecipe} from '../src/recipe-reader.ts';
import {displayName} from '../src/recipe-book-data.ts';
import type {Blueprint} from '../src/blueprint.ts';

// 1.20.1 has cobwebs, slime blocks and stone, but no breeze rod.
const older = (id:string) => id !== 'minecraft:breeze_rod';

test('automatic brewing: every vanilla mix in three bottle types, container conversions for every potion, all heated', () => {
  const recipes = potionMixingRecipes(older);
  const awkward = recipes.filter(r => r.outputs[0].id === potionFluidId('regular', 'minecraft:awkward'));
  assert.equal(awkward.length, 1);
  // A regular water bottle is plain water.
  assert.equal(awkward[0].inputs[1].options[0].id, 'minecraft:water');
  assert.equal(awkward[0].inputs[0].options[0].id, 'minecraft:nether_wart');
  assert.ok(recipes.every(r => r.heat === 'heated' && r.type === 'create:mixing' && r.origin === 'brewing'));
  assert.ok(recipes.some(r => r.outputs[0].id === 'create:potion@splash/minecraft:strong_swiftness'));
  const splashLuck = recipes.find(r => r.outputs[0].id === 'create:potion@splash/minecraft:luck');
  assert.equal(splashLuck?.inputs[0].options[0].id, 'minecraft:gunpowder');
  // 1.20.1 has no breeze rod: no wind charged potion, not even through gunpowder.
  assert.ok(!recipes.some(r => /wind_charged|oozing|infested|weaving/.test(r.outputs[0].id)));
  assert.ok(!recipes.some(r => r.inputs[0].options[0].id === 'minecraft:stone'));
  assert.ok(potionMixingRecipes(() => true).some(r => r.outputs[0].id === 'create:potion@lingering/minecraft:wind_charged'));
  assert.equal(new Set(recipes.map(r => r.id)).size, recipes.length);
});

test('potion names come from the vanilla bottle items, with the level', () => {
  const names = {'item.minecraft.potion.effect.swiftness':'迅捷药水', 'item.minecraft.splash_potion.effect.strength':'喷溅型力量药水'};
  assert.equal(potionName('create:potion@regular/minecraft:long_swiftness', names), '迅捷药水（延长）');
  assert.equal(displayName('fluid:create:potion@splash/minecraft:strong_strength', names), '喷溅型力量药水 II');
  assert.equal(potionName('create:honey', names), undefined);
});

test('potion fluids in recipe files join the same entries: 1.21 components and 1.20 NBT', () => {
  assert.deepEqual(potionFromData({'minecraft:potion_contents':{potion:'minecraft:healing'}, 'create:potion_fluid_bottle_type':'splash'}), {bottle:'splash', potion:'minecraft:healing'});
  assert.deepEqual(potionFromData({Potion:'minecraft:water', Bottle:'REGULAR'}), {bottle:'regular', potion:'minecraft:water'});
  const r = readRecipe('x:y', {type:'create:filling', ingredients:[{item:'minecraft:glass_bottle'},{fluid:'create:potion', amount:250, nbt:{Potion:'minecraft:swiftness', Bottle:'SPLASH'}}], results:[{item:'minecraft:splash_potion'}]});
  assert.ok(r?.inputs.some(sl => sl.options.some(o => o.id === 'create:potion@splash/minecraft:swiftness' && o.fluid)));
  assert.deepEqual(parsePotionFluid('create:potion@lingering/minecraft:poison'), {bottle:'lingering', potion:'minecraft:poison'});
});

test('fluid icons use the fluid block model particle, then common still paths; water is tinted', () => {
  const files = new Map<string,any>([
    ['assets/minecraft/blockstates/water.json', {variants:{'':{model:'minecraft:block/water'}}}],
    ['assets/minecraft/models/block/water.json', {textures:{particle:'block/water_still'}}],
    ['assets/minecraft/textures/block/water_still.png', 1],
    ['assets/create/textures/fluid/chocolate_still.png', 1],
    ['assets/create/textures/fluid/potion_still.png', 1],
  ]);
  const res = {files, json:(p:string) => files.get(p)};
  assert.deepEqual(fluidTexture('minecraft:water', res), {texture:'assets/minecraft/textures/block/water_still.png', color:0x3F76E4});
  assert.equal(fluidTexture('create:chocolate', res)?.texture, 'assets/create/textures/fluid/chocolate_still.png');
  assert.equal(fluidTexture('create:potion@regular/minecraft:healing', res)?.color, 0xF82423);
  assert.equal(fluidTexture('mod:unknown', res), undefined);
});

test('a simulated switch shows its setting in the block state when the state can show it', () => {
  const lever = {name:'minecraft:lever', properties:{face:'wall', facing:'north', powered:'false'}};
  assert.equal(overrideLook(lever, {enabled:true, strength:15})?.properties.powered, 'true');
  assert.equal(overrideLook(lever, {enabled:false, strength:15}), undefined);
  assert.equal(overrideLook({name:'minecraft:heavy_weighted_pressure_plate', properties:{power:'0'}}, {enabled:true, strength:7})?.properties.power, '7');
  assert.equal(overrideLook({name:'minecraft:redstone_torch', properties:{lit:'true'}}, {enabled:false, strength:0})?.properties.lit, 'false');
  assert.equal(overrideLook({name:'create:analog_lever', properties:{face:'wall', facing:'north'}}, {enabled:true, strength:9}), undefined);
});

test('state edits change one block, reuse or add a palette entry, and go back to the saved state', () => {
  const bp = {palette:[{name:'create:blaze_burner', properties:{blaze:'kindled', facing:'north'}}], blocks:[{pos:[0,0,0], state:0}, {pos:[1,0,0], state:0}]} as unknown as Blueprint;
  const edits = new StateEdits(bp), [a, b] = bp.blocks;
  edits.set(a, {blaze:'seething'});
  assert.equal(bp.palette[a.state].properties.blaze, 'seething');
  assert.equal(bp.palette[a.state].properties.facing, 'north');
  assert.equal(b.state, 0); assert.ok(edits.has(a));
  edits.set(b, {blaze:'seething'}); assert.equal(b.state, a.state); assert.equal(bp.palette.length, 2);
  edits.set(a, {blaze:'kindled'}); assert.equal(a.state, 0); assert.ok(!edits.has(a));
  edits.resetAll(); assert.equal(b.state, 0); assert.equal(edits.size, 0);
});

test('ids saved in block data are found as clues', () => {
  const nbt = {type:10, value:{Filter:{type:10, value:{id:{type:8, value:'minecraft:iron_ingot'}, Count:{type:1, value:1}}}, Name:{type:8, value:'not an id'}}} as any;
  assert.deepEqual([...nbtIds(nbt)], ['minecraft:iron_ingot']);
});
