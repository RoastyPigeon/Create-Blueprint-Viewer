import type {RecipeEntry,Slot,Stack} from './recipe-reader.ts';
import {potionFluidId,potionItemId,potionKinds,type Bottle,type BrewingMix} from './potion-mixing.ts';
/**
 * [块] 由游戏代码生成的机械动力自动化配方
 * 负责: 搅拌器自动无序合成、辊压机自动压缩、注液器通用装填、分液池通用倒出、斧头剥皮（仅手动）
 * 接入: resources.ts 建配方书时，读完配方文件后调用 `automationRecipes`，结果并进索引
 * 别用于: 机械动力自己的配方文件（已经读到）；自动酿造在 potion-mixing.ts
 * 依据: Create 6.0.8 的 CRecipes 开关与实现：
 *   - MechanicalMixerBlockEntity：无序合成、原料超过 1 个、不属于压缩的，搅拌器可做（allowShapelessInMixer）
 *   - MechanicalPressBlockEntity.canCompress：合成配方原料正好 4 或 9 个且全部相同，辊压机塑形可做（allowShapedSquareInPress）
 *   - AllRecipeTypes.shouldIgnoreInAutomation：配方 id 以 _manual_only 结尾，或序列化器在 create:automation_ignore 标签里
 *   - GenericItemFilling / GenericItemEmptying：空桶装 1000 mB 有桶的流体，玻璃瓶装 250 mB 水或药水，反过来倒出
 *   - LogStrippingFakeRecipes：JEI 里“任意斧头右键原木”的展示配方（物品应用，手动），动力锯不会剥皮
 * 关键词: 自动化 无序合成 压缩 打包 注液 分液 装桶 装瓶 剥皮 斧头
 */

export interface AutomationInput {
  /** Recipes read from files and exports. */
  recipes:readonly RecipeEntry[];
  /** Fluids that exist (registry, else seen in recipes). */
  fluids:Iterable<string>;
  /** Items that exist. */
  items:Iterable<string>;
  hasItem(id:string):boolean;
  /** Recipe serializers Create skips in automation (create:automation_ignore). */
  ignoredSerializers?:ReadonlySet<string>;
  /** The exported brewing table, when there is one: its potions get bottle filling and emptying. */
  brewing?:readonly BrewingMix[];
}

const item = (id:string, count=1):Stack => ({id, tag:false, fluid:false, count, chance:1});
const fluid = (id:string, count:number):Stack => ({id, tag:false, fluid:true, count, chance:1});
const entry = (id:string, type:string, inputs:Slot[], outputs:Stack[], origin:RecipeEntry['origin'], extra:Partial<RecipeEntry> = {}):RecipeEntry =>
  ({id, type, inputs, outputs, inputCertainty:'known', outputCertainty:'known', simplified:false, conditional:false, unread:[], origin, ...extra});

const isCrafting = (r:RecipeEntry) => /^minecraft:crafting(?:_shaped|_shapeless)?$/.test(r.type);
const isShaped = (r:RecipeEntry) => r.type === 'minecraft:crafting_shaped' || !!r.grid;
const slotKey = (s:Slot) => s.options.map(o => (o.tag ? '#' : '')+o.id).sort().join('|');
/** Create's canCompress: exactly 4 or 9 ingredients, all the same. */
export function canCompress(r:RecipeEntry) {
  if (!isCrafting(r) || (r.inputs.length !== 4 && r.inputs.length !== 9)) return false;
  const first = slotKey(r.inputs[0]);
  return !!first && r.inputs.every(s => s.options.length && slotKey(s) === first);
}
const ignored = (r:RecipeEntry, serializers?:ReadonlySet<string>) => r.id.endsWith('_manual_only') || !!serializers?.has(r.type);

export function automationRecipes(input:AutomationInput):RecipeEntry[] {
  const out:RecipeEntry[] = [];
  const path = (id:string) => id.replace(':', '/');
  for (const r of input.recipes) {
    if (!isCrafting(r) || !r.outputs.length || ignored(r, input.ignoredSerializers)) continue;
    if (canCompress(r)) {
      out.push(entry('create:automatic_packing/'+path(r.id), 'create:compacting', r.inputs.map(s => ({options:s.options})), r.outputs, 'packing',
        {inputCertainty:r.inputCertainty, outputCertainty:r.outputCertainty}));
      continue;
    }
    const filled = r.inputs.filter(s => s.options.length);
    if (!isShaped(r) && filled.length > 1)
      out.push(entry('create:automatic_shapeless/'+path(r.id), 'create:mixing', filled, r.outputs, 'shapeless',
        {inputCertainty:r.inputCertainty, outputCertainty:r.outputCertainty}));
  }
  // Spout and drain: buckets for every fluid with a "<fluid>_bucket" item, bottles for water and potions.
  for (const f of new Set(input.fluids)) {
    if (/:flowing_|_flowing$|^minecraft:empty$|@/.test(f) || f === 'create:potion') continue;
    const bucket = f+'_bucket';
    if (!input.hasItem(bucket)) continue;
    const known = /^(minecraft|create):/.test(f) ? 'known' : 'guessed';
    out.push(entry('create:generic_filling/'+path(bucket), 'create:filling', [{options:[item('minecraft:bucket')]},{options:[fluid(f, 1000)]}], [item(bucket)], 'filling', {outputCertainty:known}));
    out.push(entry('create:generic_emptying/'+path(bucket), 'create:emptying', [{options:[item(bucket)]}], [fluid(f, 1000), item('minecraft:bucket')], 'emptying', {outputCertainty:known}));
  }
  if (input.hasItem('minecraft:glass_bottle')) for (const [bottle, potion] of potionKinds(input.hasItem, input.brewing)) {
    const liquid = potionFluidId(bottle as Bottle, potion), filledBottle = potionItemId(bottle as Bottle, potion), name = bottle+'/'+path(potion);
    out.push(entry('create:generic_filling/'+name, 'create:filling', [{options:[item('minecraft:glass_bottle')]},{options:[fluid(liquid, 250)]}], [item(filledBottle)], 'filling'));
    out.push(entry('create:generic_emptying/'+name, 'create:emptying', [{options:[item(filledBottle)]}], [fluid(liquid, 250), item('minecraft:glass_bottle')], 'emptying'));
  }
  // Axe stripping, shown as Create's JEI shows it: logs, woods, stems and hyphae with a "stripped_" twin.
  for (const id of new Set(input.items)) {
    const [ns, name] = id.split(':');
    if (!name || name.startsWith('stripped_')) continue;
    const stripped = ns+':stripped_'+name;
    if (input.hasItem(stripped)) out.push(entry('create:axe_stripping/'+path(id), 'create:axe_stripping', [{options:[item(id)]}], [item(stripped)], 'stripping',
      {outputCertainty: ns === 'minecraft' ? 'known' : 'guessed'}));
  }
  return out;
}
