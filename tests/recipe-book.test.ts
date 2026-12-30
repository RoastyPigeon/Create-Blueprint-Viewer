// [测] 配方读取（统一格式）、物品和流体标签、配方索引
// 查: 接口约定 | 集成 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {readRecipe} from '../src/recipe-reader.ts';
import {Tags,itemTagPath,fluidTagPath} from '../src/tags.ts';
import {RecipeIndex} from '../src/recipe-index.ts';
import {recipeSlotPixels,baseMaterial,tagView,sortBook,readFolders,toggleInFolder,addToFolder,freeFolderName,type BookItem} from '../src/recipe-book-data.ts';
import {Resources} from '../src/resources.ts';

const json = (v:unknown) => strToU8(JSON.stringify(v));
const ids = (list:{id:string}[]) => list.map(s => s.id);

test('full recipe icons match the display pixel grid at common zoom levels', () => {
  assert.deepEqual([.25, 1, 1.25, 1.5, 2, 4].map(recipeSlotPixels), [16, 32, 40, 48, 64, 96]);
});

test('application cards distinguish log and wood bases without naming a rotating example', () => {
  const recipe = (tag:string) => readRecipe('pack:test', {type:'create:item_application',
    ingredients:[{tag},{item:'create:brass_ingot'}], results:[{item:'create:brass_casing'}]})!;
  for (const [tag, label] of [['forge:stripped_logs','去皮原木'],['forge:stripped_wood','去皮木头'],
    ['c:stripped_logs','去皮原木'],['c:stripped_woods','去皮木头']]) {
    assert.deepEqual(baseMaterial(recipe(tag), {}), {tag:'#'+tag, label});
  }
  assert.equal(baseMaterial(recipe('c:stripped_woods'), {'tag.item.c.stripped_woods':'Stripped Wood Blocks'})?.label, '去皮木头');
  const custom = recipe('pack:base/metal');
  assert.equal(baseMaterial(custom, {'tag.item.pack.base.metal':'金属板'})?.label, '金属板');
  assert.equal(baseMaterial(custom, {})?.label, '#pack:base/metal');
  assert.equal(baseMaterial({...custom,type:'create:mixing'}, {}), undefined);
});

test('vanilla shaped recipe keeps its grid with empty cells', () => {
  const r = readRecipe('minecraft:torch', {type:'minecraft:crafting_shaped', pattern:['X','#'], key:{X:{item:'minecraft:coal'},'#':{tag:'c:rods/wooden'}}, result:{id:'minecraft:torch', count:4}})!;
  assert.deepEqual(r.grid, {width:1, height:2});
  assert.equal(r.inputs.length, 2);
  assert.deepEqual(r.inputs[1].options[0], {id:'c:rods/wooden', tag:true, fluid:false, count:1, chance:1});
  assert.deepEqual(r.outputs, [{id:'minecraft:torch', tag:false, fluid:false, count:4, chance:1}]);
  assert.equal(r.inputCertainty, 'known'); assert.equal(r.outputCertainty, 'known');
  assert.deepEqual(r.unread, []);
  const wide = readRecipe('x', {type:'minecraft:crafting_shaped', pattern:['A A'], key:{A:{item:'minecraft:stick'}}, result:{id:'minecraft:ladder'}})!;
  assert.deepEqual(wide.inputs.map(s => s.options.length), [1,0,1]);
});

test('shapeless alternatives stay in one slot', () => {
  const r = readRecipe('x', {type:'minecraft:crafting_shapeless', ingredients:[[{item:'minecraft:oak_planks'},{item:'minecraft:birch_planks'}], 'minecraft:stick'], result:{id:'minecraft:oak_button'}})!;
  assert.equal(r.inputs.length, 2);
  assert.deepEqual(ids(r.inputs[0].options), ['minecraft:oak_planks','minecraft:birch_planks']);
  assert.equal(r.grid, undefined);
});

test('Create processing: fluids, chances, heat and time', () => {
  const r = readRecipe('create:mixing/x', {type:'create:mixing', heat_requirement:'heated', processing_time:100,
    ingredients:[{tag:'c:ingots/iron'}, {type:'fluid_tag', fluid_tag:'c:lava', amount:250}],
    results:[{id:'create:andesite_alloy', count:2}, {id:'minecraft:gravel', chance:0.25}]})!;
  assert.equal(r.heat, 'heated'); assert.equal(r.duration, 100); assert.equal(r.durationCertainty, 'known');
  assert.deepEqual(r.inputs[1].options[0], {id:'c:lava', tag:true, fluid:true, count:250, chance:1});
  assert.equal(r.outputs[1].chance, 0.25);
  assert.equal(r.inputCertainty, 'known');
});

test('exporter fallback is trusted and keeps its grid size', () => {
  const r = readRecipe('ironjetpacks:x', {type:'ironjetpacks:jetpack_upgrade', viewer_fallback:true, pattern_width:3, pattern_height:3,
    ingredients:[{item:'a:a'},null,{item:'a:a'},{item:'a:b'},{item:'a:c'},{item:'a:b'},{item:'a:a'},null,{item:'a:a'}], result:{id:'ironjetpacks:jetpack'}})!;
  assert.equal(r.simplified, true);
  assert.deepEqual(r.grid, {width:3, height:3});
  assert.equal(r.inputs.length, 9); assert.equal(r.inputs[1].options.length, 0);
  assert.equal(r.inputCertainty, 'known'); assert.equal(r.outputCertainty, 'known');
});

test('unfamiliar mods: common names are guessed, the rest is reported unread', () => {
  const aae = readRecipe('advanced_ae:x', {type:'advanced_ae:reaction', input_items:[{ingredient:{item:'ae2:fluix_crystal'}, amount:16}],
    fluid:{fluidStack:{id:'minecraft:water', amount:500}}, output:{id:'ae2:fluix_pearl', '#':64}, energy:5000})!;
  assert.equal(aae.inputCertainty, 'guessed'); assert.equal(aae.outputCertainty, 'guessed');
  assert.deepEqual(aae.outputs, [{id:'ae2:fluix_pearl', tag:false, fluid:false, count:64, chance:1}]);
  assert.equal(aae.inputs[0].options[0].count, 16);
  assert.ok(aae.unread.includes('energy'));
  const odd = readRecipe('x:y', {type:'x:weird', stuff:{thing:1}})!;
  assert.equal(odd.inputCertainty, 'unknown'); assert.equal(odd.outputCertainty, 'unknown');
  assert.deepEqual(odd.unread, ['stuff']);
  // Standard field names on a mod's own recipe are still a guess: the mod may mean something else by them.
  assert.equal(readRecipe('x:z', {type:'x:press', ingredient:{item:'a:b'}, result:{id:'a:c'}})!.inputCertainty, 'guessed');
});

test('registry decides fluid versus item for bare ids', () => {
  const registry = {items:new Set(['a:bucket']), fluids:new Set(['a:oil'])};
  const r = readRecipe('x:y', {type:'x:refine', input:{id:'a:oil', amount:100}, output:{id:'a:bucket', amount:1}}, registry)!;
  assert.equal(r.inputs[0].options[0].fluid, true);
  assert.equal(r.outputs[0].fluid, false);
});

test('tags resolve replace, nested tags and cycles', () => {
  const tags = new Tags(itemTagPath);
  const files:Record<string,Uint8Array> = {
    'data/c/tags/item/ingots.json': json({values:['#c:ingots/iron','minecraft:gold_ingot']}),
    'data/c/tags/item/ingots/iron.json': json({values:['minecraft:iron_ingot',{id:'other:iron_ingot', required:false},'#c:ingots']}),
    'data/c/tags/fluid/water.json': json({values:['minecraft:water']}),
  };
  tags.add(files);
  assert.deepEqual([...tags.members('c:ingots')].sort(), ['minecraft:gold_ingot','minecraft:iron_ingot','other:iron_ingot']);
  assert.ok('data/c/tags/fluid/water.json' in files, 'fluid tags are left for the fluid table');
  tags.add({'data/c/tags/items/ingots/iron.json': json({replace:true, values:['minecraft:iron_ingot']})});
  assert.ok(tags.replaced('c:ingots/iron'));
  assert.ok(!tags.contains('c:ingots', 'other:iron_ingot'));
  const fluids = new Tags(fluidTagPath); fluids.add(files);
  assert.ok(fluids.contains('c:water', 'minecraft:water'));
});

test('index answers sources, uses through tags, and types', () => {
  const itemTags = new Tags(itemTagPath), fluidTags = new Tags(fluidTagPath);
  itemTags.add({'data/c/tags/item/ingots/iron.json': json({values:['minecraft:iron_ingot']})});
  fluidTags.add({'data/c/tags/fluid/lava.json': json({values:['minecraft:lava']})});
  const files = new Map<string,Uint8Array>([
    ['data/a/recipe/block.json', json({type:'minecraft:crafting_shaped', pattern:['##','##'], key:{'#':{tag:'c:ingots/iron'}}, result:{id:'minecraft:iron_block'}})],
    ['data/a/recipe/melt.json', json({type:'create:mixing', ingredients:[{type:'fluid_tag', fluid_tag:'c:lava', amount:100}], results:[{id:'minecraft:obsidian'}]})],
    ['data/a/recipe/broken.json', strToU8('{not json')],
    ['assets/a/models/block/x.json', json({})],
  ]);
  const index = RecipeIndex.build(files, itemTags, fluidTags, {items:new Set(['minecraft:stone']), fluids:new Set(['minecraft:lava'])});
  assert.deepEqual(index.sources('minecraft:iron_block').map(r => r.id), ['a:block']);
  assert.deepEqual(index.uses('minecraft:iron_ingot').map(r => r.id), ['a:block'], 'four grid cells, one recipe');
  assert.deepEqual(index.usesTag('c:ingots/iron').map(r => r.id), ['a:block']);
  assert.deepEqual(index.uses('fluid:minecraft:lava').map(r => r.id), ['a:melt']);
  assert.deepEqual(index.uses('minecraft:lava'), [], 'the item and the fluid stay apart');
  assert.deepEqual(index.types(), [{type:'minecraft:crafting_shaped', count:1},{type:'create:mixing', count:1}]);
  assert.ok(index.known.has('minecraft:stone'));
  assert.deepEqual(index.stats(), {recipes:2, types:2, items:5, unreadableRecipes:0, guessedRecipes:0});
});

test('resources build the recipe book from a world export and drop it when more resources arrive', async () => {
  const res = new Resources();
  await res.add(zipSync({
    'version.json': json({id:'1.21.1', world_version:3955}),
    'blueprint-viewer/defaults.json': json({}),
    'blueprint-viewer/registry-v1.json': json({items:['minecraft:iron_ingot','minecraft:iron_block'], fluids:['minecraft:water']}),
    'data/c/tags/item/ingots/iron.json': json({replace:true, values:['minecraft:iron_ingot']}),
    'data/c/tags/fluid/water.json': json({replace:true, values:['minecraft:water']}),
    'data/minecraft/recipe/iron_block.json': json({type:'minecraft:crafting_shaped', pattern:['###','###','###'], key:{'#':{tag:'c:ingots/iron'}}, result:{id:'minecraft:iron_block'}}),
  }).buffer, 'export.zip');
  const book = res.recipeBook();
  assert.equal(book.stats().recipes, 1);
  assert.deepEqual(book.uses('minecraft:iron_ingot').map(r => r.id), ['minecraft:iron_block']);
  assert.ok(book.known.has('fluid:minecraft:water'));
  assert.equal(res.recipeBook(), book, 'cached');
  await res.add(zipSync({'data/x/recipe/y.json': json({type:'x:y', output:{id:'minecraft:iron_ingot'}})}).buffer, 'extra.zip');
  assert.notEqual(res.recipeBook(), book);
  assert.equal(res.recipeBook().sources('minecraft:iron_ingot')[0].outputCertainty, 'guessed');
});

test('common nesting in other mods: wrapped stacks, named slots, fluid fields', () => {
  const first = (json:object) => readRecipe('x:y', {type:'x:y', ...json})!;
  assert.deepEqual(first({result:[{item:{id:'a:mushroom', count:5}}]}).outputs.map(s => s.id+'x'+s.count), ['a:mushroomx5']);
  assert.deepEqual(first({result:{basePredicate:{item:'a:redstone'}, count:6}}).outputs.map(s => s.id+'x'+s.count), ['a:redstonex6']);
  assert.deepEqual(first({secondaries:[{output:{item:'a:ingot'}, chance:0.5}]}).outputs.map(s => s.chance), [0.5]);
  assert.deepEqual(first({output_items:[{tag:{tag:'c:raw/tungsten', count:2}}]}).outputs.map(s => '#'+s.id+'x'+s.count), ['#c:raw/tungstenx2']);
  const press = first({ingredients:{middle:{tag:'c:gems/certus'}, top:{item:'ae2:press'}}});
  assert.deepEqual(press.inputs.map(s => s.options[0].id), ['c:gems/certus','ae2:press']);
  const cast = first({fluid:{tag:'c:molten_steel', amount:360}, result:{id:'a:cast'}});
  assert.deepEqual(cast.inputs[0].options[0], {id:'c:molten_steel', tag:true, fluid:true, count:360, chance:1});
  assert.equal(first({fluidInput:{fluid:'#c:turbofuel', amount:100}}).inputs[0].options[0].tag, true);
  assert.equal(first({ingredient:{base:{tag:'c:tuff'}, subtracted:{item:'a:b'}, type:'neoforge:difference'}}).inputs[0].options[0].id, 'c:tuff');
});

test('a mod serializer under a vanilla recipe type is not trusted', () => {
  const r = readRecipe('reliquary:x', {type:'minecraft:crafting', serializer:'reliquary:alkahestry_crafting', ingredient:{item:'minecraft:clay'}, result_count:4})!;
  assert.equal(r.inputCertainty, 'guessed');
  assert.equal(readRecipe('a:b', {type:'minecraft:crafting', serializer:'minecraft:crafting_shapeless', ingredients:['minecraft:stick'], result:{id:'a:b'}})!.inputCertainty, 'known');
});

test('named outputs, a wrapped recipe and resource/block wrappers are read as guesses', () => {
  const first = (json:object) => readRecipe('x:y', {type:'x:y', ...json})!;
  assert.deepEqual(first({inputs:{item:{tag:'c:crops'}}, outputs:{fluid_output:{id:'p:oil', amount:20}}}).outputs, [{id:'p:oil', tag:false, fluid:true, count:20, chance:1}]);
  assert.deepEqual(first({output:{resource:{id:'p:program', count:1}}}).outputs.map(s => s.id), ['p:program']);
  assert.deepEqual(first({input:{fluid:{id:'minecraft:lava'}}, output:{block:{id:'minecraft:obsidian'}}}).outputs.map(s => s.id), ['minecraft:obsidian']);
  assert.deepEqual(first({result:{type:'m:squid', souls:0.25}}).outputs, [], 'strings inside an unknown object are not items');
  const wrapped = readRecipe('r:card', {type:'minecraft:crafting', serializer:'mcjtylib:copy_components',
    recipe:{key:{G:{tag:'c:glass_blocks'}}, pattern:['GG'], result:{id:'r:card', count:1}}})!;
  assert.deepEqual(wrapped.grid, {width:2, height:1});
  assert.deepEqual(wrapped.outputs.map(s => s.id), ['r:card']);
  assert.equal(wrapped.inputCertainty, 'guessed'); assert.equal(wrapped.outputCertainty, 'guessed');
});

test('ids with an amount that are neither item nor fluid become "other" resources, not items', () => {
  const registry = {items:new Set(['m:polonium']), fluids:new Set<string>()};
  const r = readRecipe('m:x', {type:'m:mix', left_input:{chemical:'m:blue', amount:1}, output:{id:'m:cyan', amount:2}}, registry)!;
  assert.equal(r.outputs[0].kind, 'other');
  assert.deepEqual(r.inputs, [], 'the {chemical} field is left for a player-defined resource type');
  assert.ok(r.unread.includes('left_input'));
  assert.equal(readRecipe('m:y', {type:'m:a', output:{id:'m:polonium', count:1}}, registry)!.outputs[0].kind, undefined);
});

test('book list: names, counts, prefixes and facet counts', async () => {
  const {bookItems,filterBook,parseQuery,toggleToken,typeLabel,machinesFor,commonTags,groupTest,queryRules,readRuleGroups} = await import('../src/recipe-book-data.ts');
  const files = new Map<string,Uint8Array>([
    ['data/create/recipe/mixing/brass.json', json({type:'create:mixing', ingredients:[{tag:'c:ingots/copper'},{item:'create:zinc_ingot'}], results:[{id:'create:brass_ingot', count:2}]})],
    ['data/minecraft/recipe/iron_block.json', json({type:'minecraft:crafting_shaped', pattern:['###'], key:{'#':{item:'minecraft:iron_ingot'}}, result:{id:'minecraft:iron_block'}})],
    ['data/x/recipe/odd.json', json({type:'x:odd', weird:{a:1}})],
  ]);
  const itemTags = new Tags(itemTagPath);
  itemTags.add({'data/c/tags/item/ingots/copper.json':json({values:['minecraft:copper_ingot']}), 'data/c/tags/item/ingots.json':json({values:['#c:ingots/copper','minecraft:iron_ingot','create:zinc_ingot']})});
  const index = RecipeIndex.build(files as any, itemTags, new Tags(fluidTagPath));
  const names = {'item.create.brass_ingot':'黄铜锭','item.minecraft.iron_ingot':'铁锭','create.recipe.mixing':'搅拌'};
  const items = bookItems(index, names);
  const expanded=bookItems(index,names,new Set(['create:creative_motor','create:brass_ingot']));
  assert.equal(expanded.length,items.length+1);
  assert.equal(expanded.find(i=>i.key==='create:creative_motor')?.sources,0);
  assert.equal(index.known.has('create:creative_motor'),false);
  const brass = items.find(i => i.key === 'create:brass_ingot')!;
  assert.equal(brass.name, '黄铜锭'); assert.equal(brass.sources, 1); assert.equal(brass.mod, 'create');
  assert.equal(items.find(i => i.key === 'minecraft:iron_ingot')!.uses, 1);
  assert.equal(items[0].mod, 'minecraft', 'vanilla first');
  const all = {kind:'all', relation:'all'} as const;
  assert.deepEqual(parseQuery('@create #ingots 黄铜 in:mix OUT:crafting'), {mods:['create'], tags:['ingots'], terms:['黄铜'], ins:['mix'], outs:['crafting']});
  // Recipe kinds: ingredients through tags count; part of the kind id matches.
  const keys = (q:string) => filterBook(items, parseQuery(q), all, index).items.map(i => i.key).sort();
  assert.deepEqual(keys('in:mixing'), ['create:zinc_ingot','minecraft:copper_ingot']);
  assert.deepEqual(keys('out:mix'), ['create:brass_ingot']);
  assert.deepEqual(keys('in:crafting'), ['minecraft:iron_ingot']);
  assert.deepEqual(keys('in:nothing'), []);
  // Rule groups: same matching as the search; any / all / none; blank rules skipped; no rules holds nothing.
  const pick = (g:Parameters<typeof groupTest>[0]) => { const t = groupTest(g, index); return items.filter(t).map(i => i.key).sort(); };
  assert.deepEqual(pick({name:'a', mode:'any', rules:[{kind:'out', value:'mixing'}, {kind:'name', value:'铁'}]}), ['create:brass_ingot','minecraft:iron_ingot']);
  assert.deepEqual(pick({name:'a', mode:'all', rules:[{kind:'tag', value:'#c:ingots'}, {kind:'mod', value:'create'}]}), ['create:zinc_ingot']);
  const none = pick({name:'a', mode:'none', rules:[{kind:'mod', value:'@minecraft'}, {kind:'name', value:' '}]});
  assert.ok(none.length && none.every(k => !k.startsWith('minecraft:')), 'exclude drops vanilla');
  assert.deepEqual(pick({name:'a', mode:'all', rules:[]}), []);
  assert.deepEqual(pick({name:'a', mode:'any', rules:[{kind:'name', value:'tong'}]}), [], 'pinyin waits for the dictionary like the search');
  assert.deepEqual(queryRules(parseQuery('铁 @create in:mix')), [{kind:'name', value:'铁'}, {kind:'mod', value:'create'}, {kind:'in', value:'mix'}]);
  assert.deepEqual(readRuleGroups([{name:'g', mode:'bad', rules:[{kind:'tag', value:'x'}, {kind:'zzz', value:'y'}, 5]}, {rules:[]}]), [{name:'g', mode:'any', rules:[{kind:'tag', value:'x'}]}]);
  assert.deepEqual(readRuleGroups(null), []);
  assert.equal(filterBook(items, parseQuery('#ingot'), all, index).items.length, 3, 'part of a tag id matches');
  assert.deepEqual(filterBook(items, parseQuery('#copper'), all, index).items.map(i => i.key), ['minecraft:copper_ingot']);
  assert.equal(toggleToken('@create 铁', '@create'), '铁 ');
  assert.equal(toggleToken('铁', '#c:ingots'), '铁 #c:ingots ');
  assert.deepEqual(filterBook(items, parseQuery('黄铜'), all, index).items.map(i => i.key), ['create:brass_ingot']);
  const tagged = filterBook(items, parseQuery('#c:ingots'), all, index);
  assert.deepEqual(tagged.items.map(i => i.key).sort(), ['create:zinc_ingot','minecraft:copper_ingot','minecraft:iron_ingot']);
  const create = filterBook(items, parseQuery('@create'), {kind:'all', relation:'craftable'}, index);
  assert.deepEqual(create.items.map(i => i.key), ['create:brass_ingot']);
  assert.ok(create.mods.some(m => m.mod === 'minecraft'), 'mod counts ignore the mod filter itself');
  assert.equal(create.relations.used, 1, 'relation counts apply the mod filter');
  assert.equal(filterBook(items, parseQuery(''), {...all, only:new Set(['minecraft:iron_block'])}, index).items.length, 1);
  assert.equal(typeLabel('create:mixing', names), '搅拌'); assert.equal(typeLabel('minecraft:crafting', {}), '合成'); assert.equal(typeLabel('x:odd_thing', {}), 'odd thing');
  assert.ok(machinesFor('create:mixing').includes('create:mechanical_mixer'));
  const {typeMethods} = await import('../src/recipe-book-data.ts');
  const blocks = {'block.minecraft.furnace':'熔炉','block.create.encased_fan':'鼓风机'};
  assert.equal(typeLabel('minecraft:smelting', {}), '熔炼', 'furnace and fan blasting are one recipe kind');
  assert.deepEqual(typeMethods('minecraft:smelting', blocks), ['熔炉','鼓风机 + 熔岩']);
  assert.deepEqual(typeMethods('minecraft:smelting', blocks, false), ['熔炉'], 'no fan without Create');
  assert.deepEqual(typeMethods('create:splashing', blocks), ['鼓风机 + 水']); assert.equal(typeLabel('create:splashing', {}), '洗涤');
  assert.ok(machinesFor('minecraft:smelting').includes('create:encased_fan'));
  assert.ok(machinesFor('minecraft:smelting').includes('minecraft:furnace'));
  assert.deepEqual(commonTags(index).map(t => t.tag), ['c:ingots']);
  assert.ok(index.paths.get('create:mixing/brass')?.endsWith('brass.json'));
});

test('recipes for missing mods are skipped, and their items left out', async () => {
  const {conditionsMet} = await import('../src/recipe-index.ts');
  const has = (m:string) => m === 'create' || m === 'minecraft';
  assert.equal(conditionsMet({'neoforge:conditions':[{type:'neoforge:mod_loaded', modid:'ic2'}]}, has), false);
  assert.equal(conditionsMet({conditions:[{type:'forge:not', value:{type:'forge:mod_loaded', modid:'ic2'}}]}, has), true);
  assert.equal(conditionsMet({'fabric:load_conditions':[{condition:'fabric:all_mods_loaded', values:['create','ic2']}]}, has), false);
  assert.equal(conditionsMet({'neoforge:conditions':[{type:'neoforge:tag_empty', tag:'c:x'}]}, has), true);
  const files = new Map<string,Uint8Array>([
    ['data/create/recipe/compat/ic2/crushing.json', json({type:'create:crushing', 'neoforge:conditions':[{type:'neoforge:mod_loaded', modid:'ic2'}], ingredients:[{item:'ic2:tin_ore'}], results:[{id:'ic2:crushed_tin'}]})],
    ['data/create/recipe/crushing/x.json', json({type:'create:crushing', ingredients:[{item:'minecraft:gravel'}], results:[{id:'minecraft:flint'},{id:'ic2:stray'}]})],
  ]);
  const index = RecipeIndex.build(files as any, new Tags(itemTagPath), new Tags(fluidTagPath), undefined, has);
  assert.equal(index.recipes.length, 1);
  assert.deepEqual([...index.known].sort(), ['minecraft:flint','minecraft:gravel']);
  assert.equal(index.hasLoadedMod('ic2:stray'), false);
  assert.equal(index.hasLoadedMod('fluid:ic2:oil'), false);
  assert.equal(index.hasLoadedMod('minecraft:oak_log'), true);
  assert.equal(new RecipeIndex().hasLoadedMod('addon:log'), true);
});

test('a tag the resources lack falls back to another namespace, then to an item named like it', () => {
  const tags = new Tags(itemTagPath);
  tags.add({'data/forge/tags/items/ingots/iron.json': json({values:['minecraft:iron_ingot']}), 'data/c/tags/items/empty.json': json({values:[]})});
  const exists = (id:string) => id === 'minecraft:egg';
  assert.deepEqual(tagView(tags, 'c:ingots/iron', exists), {ids:['minecraft:iron_ingot'], guess:{how:'alias', from:'forge:ingots/iron'}});
  assert.deepEqual(tagView(tags, 'c:eggs', exists), {ids:['minecraft:egg'], guess:{how:'name'}});
  // A tag the resources define stays as it is, even when empty.
  assert.deepEqual(tagView(tags, 'c:empty', exists), {ids:[]});
  assert.deepEqual(tagView(tags, 'c:nothing_like_it', exists), {ids:[]});
});

test('book list sorts by name (pinyin), counts, mod and blueprint relevance, and reverses', () => {
  const item = (id:string, name:string, sources:number, uses:number):BookItem => ({key:id, id, kind:'item', mod:id.split(':')[0], name, text:name, sources, uses, guessed:false, unknown:false});
  const list = [item('create:cog', '齿轮', 3, 9), item('minecraft:apple', '苹果', 0, 2), item('create:shaft', '传动杆', 1, 30)];
  const keysOf = (l:BookItem[]) => l.map(i => i.key);
  assert.equal(sortBook(list, 'default', false, undefined, ' 传动杆 ')[0].key, 'create:shaft');
  assert.equal(sortBook(list, 'default', false, undefined, 'APPLE')[0].key, 'minecraft:apple');
  assert.equal(sortBook(list, 'default', false, undefined, 'create:shaft')[0].key, 'create:shaft');
  assert.deepEqual(keysOf(sortBook(list, 'default', false)), ['create:cog','minecraft:apple','create:shaft']);
  assert.deepEqual(keysOf(sortBook(list, 'name', false)), ['create:cog','create:shaft','minecraft:apple'], 'chi < chuan < ping, not code points');
  assert.deepEqual(keysOf(sortBook(list, 'sources', false)), ['create:cog','create:shaft','minecraft:apple']);
  assert.deepEqual(keysOf(sortBook(list, 'uses', true)), ['minecraft:apple','create:cog','create:shaft']);
  assert.deepEqual(keysOf(sortBook(list, 'mod', false)), ['minecraft:apple','create:cog','create:shaft']);
  assert.deepEqual(keysOf(sortBook(list, 'blueprint', false, k => k === 'create:shaft' ? 2 : 0)), ['create:shaft','create:cog','minecraft:apple']);
  assert.deepEqual(keysOf(list), ['create:cog','minecraft:apple','create:shaft'], 'input untouched');
});

test('favorites folders: old bookmarks become one folder; toggling and free names', () => {
  assert.deepEqual(readFolders(null, ['a','b']), [{name:'收藏', keys:['a','b']}]);
  assert.deepEqual(readFolders([{name:'x', keys:['a', 3]}, {bad:true}], ['z']), [{name:'x', keys:['a']}]);
  let f = readFolders(undefined, []);
  f = toggleInFolder(f, 0, 'a'); f = toggleInFolder(f, 0, 'b');
  assert.deepEqual(f[0].keys, ['b','a']);
  f = toggleInFolder(f, 0, 'a');
  assert.deepEqual(f[0].keys, ['b']);
  const two = [...f, {name:'收藏夹', keys:[]}];
  assert.equal(freeFolderName(two, '收藏夹'), '收藏夹 2');
  assert.equal(freeFolderName(two, '收藏夹', 1), '收藏夹', 'renaming keeps its own name');
  assert.equal(freeFolderName(two, '  '), '收藏夹 2');
  // Dropping onto a folder only adds: dropping again keeps it, other folders untouched.
  let d = addToFolder(two, 1, 'x'); d = addToFolder(d, 1, 'y'); d = addToFolder(d, 1, 'x');
  assert.deepEqual(d[1].keys, ['y','x']); assert.deepEqual(d[0].keys, ['b']);
  assert.deepEqual(addToFolder(two, 0, 'b')[0].keys, ['b']);
});

test('recipe cards name the machine and lay crafting out on a 3×3', async () => {
  const {typeMethods, methodMachines, craftGrid} = await import('../src/recipe-book-data.ts');
  const blocks = {'block.create.deployer':'机械手','block.create.mechanical_mixer':'动力搅拌器','block.create.basin':'工作盆','block.create.millstone':'石磨','block.create.crushing_wheel':'粉碎轮'};
  assert.deepEqual(typeMethods('create:deploying', blocks), ['机械手'], '“使用” says it is the deployer');
  assert.deepEqual(typeMethods('create:mixing', blocks), ['动力搅拌器 + 工作盆']);
  assert.deepEqual(typeMethods('create:milling', blocks), ['石磨','粉碎轮'], 'not the hidden crushing wheel controller');
  assert.deepEqual(typeMethods('create:sandpaper_polishing', blocks), ['手持砂纸','机械手 + 砂纸'], 'polishing keeps its own wording');
  assert.deepEqual(methodMachines('create:deploying'), ['create:deployer']);
  const s = (id:string) => ({options:[{id, tag:false, fluid:false, count:1, chance:1}]}), e = {options:[]};
  const ids = (cells:{options:{id:string}[]}[]|undefined) => cells?.map(c => c.options[0]?.id ?? '');
  // Shaped 2×2 sits in the top left.
  assert.deepEqual(ids(craftGrid({type:'minecraft:crafting', inputs:[s('a'), s('b'), e, s('c')], grid:{width:2, height:2}})), ['a','b','', '','c','', '','','']);
  // Shapeless: up to 4 fill 2 wide, more fill 3 wide.
  assert.deepEqual(ids(craftGrid({type:'minecraft:crafting', inputs:[s('a'), s('b'), s('c')]})), ['a','b','', 'c','','', '','','']);
  assert.deepEqual(ids(craftGrid({type:'minecraft:crafting', inputs:[1,2,3,4,5].map(i => s('x'+i))})), ['x1','x2','x3','x4','x5','','','','']);
  assert.equal(craftGrid({type:'create:mixing', inputs:[s('a')]}), undefined, 'not a crafting table');
  assert.equal(craftGrid({type:'minecraft:crafting', inputs:[]}), undefined, 'special recipes with no inputs');
});
