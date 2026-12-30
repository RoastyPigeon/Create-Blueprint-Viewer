import type {RecipeEntry,Stack} from './recipe-reader.ts';
/**
 * [块] 药水：原版酿造台与机械动力的自动酿造（搅拌器做药水）
 * 负责: 原版酿造台配方；换算成机械动力的搅拌配方；药水流体和药水瓶物品的编号、名称和颜色
 * 接入: resources.ts 建配方书时把 `brewingStandRecipes` / `potionMixingRecipes` 的结果并进索引（有导出的酿造表 brewing-v1.json 时按导出表生成）；recipe-reader.ts 用 `potionFluidId` 读带药水数据的流体；配方书和图标用 `potionName` / `potionColor`
 * 别用于: 没有导出酿造表时，其他模组加的酿造配方看不到（游戏代码里注册，配方文件里没有）
 * 依据: 原版 PotionBrewing 的配方（代码注册，没有数据文件）；Create PotionMixingRecipes：每条药水配方对普通、喷溅、滞留三种瓶型各生成一条，
 *   每种容器转换（火药、龙息）对所有药水各生成一条，都是 1000 mB 进 1000 mB 出、要求加热；普通瓶的水就是原版水
 * 关键词: 药水 酿造 自动酿造 搅拌器 喷溅 滞留 流体 颜色
 */

export type Bottle = 'regular'|'splash'|'lingering';
const bottles:Bottle[] = ['regular','splash','lingering'];
const POTION = 'create:potion';

/** Potion fluid id used by the viewer: plain water for a regular water bottle, else "create:potion@bottle/potion". */
export function potionFluidId(bottle:Bottle, potion:string) {
  return bottle === 'regular' && potion === 'minecraft:water' ? 'minecraft:water' : `${POTION}@${bottle}/${potion}`;
}
const bottleItem = (b:Bottle) => b === 'regular' ? 'minecraft:potion' : `minecraft:${b}_potion`;
/** Potion bottle item id used by the viewer: "minecraft:splash_potion@minecraft:swiftness". */
export function potionItemId(bottle:Bottle, potion:string) { return bottleItem(bottle)+'@'+potion; }
/** Bottle and potion of a viewer potion item id; undefined for other ids. */
export function parsePotionItem(id:string):{bottle:Bottle;potion:string}|undefined {
  const m = /^minecraft:(potion|splash_potion|lingering_potion)@(.+)$/.exec(id);
  return m ? {bottle: m[1] === 'potion' ? 'regular' : m[1].replace('_potion','') as Bottle, potion: m[2]} : undefined;
}
/** Bottle and potion of a viewer potion fluid id; undefined for other ids. */
export function parsePotionFluid(id:string):{bottle:Bottle;potion:string}|undefined {
  const m = /^create:potion@(regular|splash|lingering)\/(.+)$/.exec(id);
  return m ? {bottle: m[1] as Bottle, potion: m[2]} : undefined;
}
/** Reads the potion from a recipe's fluid stack data: 1.21 components or 1.20 NBT ({Potion, Bottle}). */
export function potionFromData(data:unknown):{bottle:Bottle;potion:string}|undefined {
  if (!data || typeof data !== 'object') return;
  let potion:string|undefined, bottle:Bottle = 'regular';
  for (const [key, value] of Object.entries(data as Record<string,unknown>)) {
    const k = key.toLowerCase();
    if (k.endsWith('potion_contents')) potion = typeof value === 'string' ? value : typeof (value as any)?.potion === 'string' ? (value as any).potion : potion;
    else if (k === 'potion' && typeof value === 'string') potion = value;
    else if (k.includes('bottle') && typeof value === 'string' && bottles.includes(value.toLowerCase() as Bottle)) bottle = value.toLowerCase() as Bottle;
  }
  return potion ? {bottle, potion: potion.includes(':') ? potion : 'minecraft:'+potion} : undefined;
}

// Vanilla PotionBrewing mixes as "from ingredient to"; potions and items in the minecraft namespace.
const mixes = `water glistering_melon_slice mundane|water ghast_tear mundane|water rabbit_foot mundane|water blaze_powder mundane|water spider_eye mundane
water sugar mundane|water magma_cream mundane|water glowstone_dust thick|water redstone mundane|water nether_wart awkward
awkward golden_carrot night_vision|night_vision redstone long_night_vision|night_vision fermented_spider_eye invisibility
long_night_vision fermented_spider_eye long_invisibility|invisibility redstone long_invisibility
awkward magma_cream fire_resistance|fire_resistance redstone long_fire_resistance
awkward rabbit_foot leaping|leaping redstone long_leaping|leaping glowstone_dust strong_leaping|leaping fermented_spider_eye slowness|long_leaping fermented_spider_eye long_slowness
slowness redstone long_slowness|slowness glowstone_dust strong_slowness
awkward turtle_helmet turtle_master|turtle_master redstone long_turtle_master|turtle_master glowstone_dust strong_turtle_master
swiftness fermented_spider_eye slowness|long_swiftness fermented_spider_eye long_slowness
awkward sugar swiftness|swiftness redstone long_swiftness|swiftness glowstone_dust strong_swiftness
awkward pufferfish water_breathing|water_breathing redstone long_water_breathing
awkward glistering_melon_slice healing|healing glowstone_dust strong_healing|healing fermented_spider_eye harming|strong_healing fermented_spider_eye strong_harming
harming glowstone_dust strong_harming|poison fermented_spider_eye harming|long_poison fermented_spider_eye harming|strong_poison fermented_spider_eye strong_harming
awkward spider_eye poison|poison redstone long_poison|poison glowstone_dust strong_poison
awkward ghast_tear regeneration|regeneration redstone long_regeneration|regeneration glowstone_dust strong_regeneration
awkward blaze_powder strength|strength redstone long_strength|strength glowstone_dust strong_strength
water fermented_spider_eye weakness|weakness redstone long_weakness
awkward phantom_membrane slow_falling|slow_falling redstone long_slow_falling`
  .split(/[|\n]/).map(line => line.trim().split(' ') as [string,string,string]);
// 1.21 additions (checked against a 1.21.1 export): four new potions, and their ingredients also make a mundane potion from water.
// Stone and slime blocks exist in 1.20.1 too, so these are gated on the breeze rod, which only 1.21 has.
const mixes121 = `awkward breeze_rod wind_charged|awkward cobweb weaving|awkward slime_block oozing|awkward stone infested
water breeze_rod mundane|water cobweb mundane|water slime_block mundane|water stone mundane`
  .split(/[|\n]/).map(line => line.trim().split(' ') as [string,string,string]);
// Potions without a mix that still exist (luck), for the container conversions.
const extraPotions = ['luck'];
// Vanilla container mixes: potion + gunpowder → splash, splash + dragon's breath → lingering.
const containers:[Bottle,string,Bottle][] = [['regular','gunpowder','splash'],['splash','dragon_breath','lingering']];

/** One brewing stand mix from the exporter's brewing-v1.json, ids in the viewer's form ("minecraft:potion@minecraft:awkward"). */
/** mixer:false — the brewing stand makes it, Create's mixer does not (a mod's own brewing recipe class; exporter 1.5.2+). */
export interface BrewingMix {input:string; ingredient:string; output:string; count?:number; mixer?:boolean}
/** The exported brewing table: its mixes and every potion's colour as the game draws it. */
export interface BrewingTable {mixes:BrewingMix[]; colors:Map<string,number>; /** Potion id to its language key suffix, as the game names it. */ names:Map<string,string>}
/** Reads brewing-v1.json; undefined when it is not in this format. */
export function readBrewingTable(raw:unknown):BrewingTable|undefined {
  const {mixes, colors, names} = (raw ?? {}) as {mixes?:unknown; colors?:unknown; names?:unknown};
  if (!Array.isArray(mixes)) return;
  return {
    mixes: mixes.filter((m):m is BrewingMix => typeof m?.input === 'string' && typeof m?.ingredient === 'string' && typeof m?.output === 'string'),
    colors: new Map(Object.entries(colors && typeof colors === 'object' ? colors : {}).filter((e):e is [string,number] => typeof e[1] === 'number')),
    names: new Map(Object.entries(names && typeof names === 'object' ? names : {}).filter((e):e is [string,string] => typeof e[1] === 'string' && !!e[1])),
  };
}

const fluidStack = (id:string):Stack => ({id, tag:false, fluid:true, count:1000, chance:1});
const usable = (hasItem:(id:string)=>boolean) =>
  [...mixes, ...(hasItem('minecraft:breeze_rod') ? mixes121 : [])].filter(([, ingredient]) => hasItem('minecraft:'+ingredient));
/** Every potion that exists in this version, in every bottle type: [bottle, "minecraft:potion"]. */
export function potionKinds(hasItem:(id:string)=>boolean, table?:readonly BrewingMix[]):[Bottle,string][] {
  if (table) {
    const kinds = new Map<string,[Bottle,string]>();
    for (const m of table) for (const id of [m.input, m.output]) { const p = parsePotionItem(id); if (p) kinds.set(id, [p.bottle, p.potion]); }
    return [...kinds.values()];
  }
  const potions = new Set<string>(['water', ...extraPotions]);
  for (const [from, , to] of usable(hasItem)) { potions.add(from); potions.add(to); }
  return bottles.flatMap(b => [...potions].map(p => [b, 'minecraft:'+p] as [Bottle,string]));
}
/** The vanilla brewing stand: each mix for each bottle type, and gunpowder / dragon's breath for every potion. 400 ticks per brew. */
export function brewingStandRecipes(hasItem:(id:string)=>boolean, table?:readonly BrewingMix[]):RecipeEntry[] {
  const out:RecipeEntry[] = [];
  const add = (id:string, ingredient:string, from:string, to:string, count=1) => out.push({
    id, type:'minecraft:brewing', inputs:[{options:[itemStack(ingredient)]},{options:[itemStack(from)]}], outputs:[{...itemStack(to), count}],
    inputCertainty:'known', outputCertainty:'known', duration:400, durationCertainty:'known', simplified:false, conditional:false, unread:[], origin:'brewing',
  });
  // The exported table is what the game itself answers, mods' brewing included.
  if (table) {
    for (const m of table) add(`minecraft:brewing/exported/${m.output}_from_${m.input}_${m.ingredient}`.replace(/[:@]/g, '/'), m.ingredient, m.input, m.output, m.count ?? 1);
    return out;
  }
  if (!hasItem('minecraft:potion')) return out;
  for (const [from, ingredient, to] of usable(hasItem))
    for (const b of bottles) add(`minecraft:brewing/${b}/${to}_from_${from}_${ingredient}`, 'minecraft:'+ingredient, potionItemId(b, 'minecraft:'+from), potionItemId(b, 'minecraft:'+to));
  const potions = new Set(potionKinds(hasItem).map(([, p]) => p));
  for (const [from, ingredient, to] of containers.filter(([, i]) => hasItem('minecraft:'+i)))
    for (const p of potions) add(`minecraft:brewing/${to}/${p.slice(10)}_from_${from}`, 'minecraft:'+ingredient, potionItemId(from, p), potionItemId(to, p));
  return out;
}
const itemStack = (id:string):Stack => ({id, tag:false, fluid:false, count:1, chance:1});

/**
 * Create's automatic brewing recipes, as mixing recipes. `hasItem` says which ingredient items exist in this
 * version (1.21 added wind charged, weaving, oozing and infested); mixes needing a missing item are left out,
 * and potions made only by those mixes drop out of the container conversions too.
 */
export function potionMixingRecipes(hasItem:(id:string)=>boolean, table?:readonly BrewingMix[]):RecipeEntry[] {
  const out:RecipeEntry[] = [], potions = new Set<string>(['water', ...extraPotions]);
  const add = (id:string, ingredient:string, from:string, to:string) => out.push({
    id, type:'create:mixing', inputs:[{options:[itemStack(ingredient)]},{options:[fluidStack(from)]}], outputs:[fluidStack(to)],
    inputCertainty:'known', outputCertainty:'known', heat:'heated', simplified:false, conditional:false, unread:[], origin:'brewing',
  });
  // From an exported table: every mix from one vanilla potion bottle to another that Create takes, as the matching potion fluids.
  if (table) {
    const seen = new Set<string>();
    for (const m of table) {
      if (m.mixer === false) continue;
      const from = parsePotionItem(m.input), to = parsePotionItem(m.output);
      if (!from || !to) continue;
      const a = potionFluidId(from.bottle, from.potion), b = potionFluidId(to.bottle, to.potion);
      const id = `create:automatic_brewing/exported/${b}_from_${a}_${m.ingredient}`.replace(/[:@]/g, '/');
      if (!seen.has(id)) { seen.add(id); add(id, m.ingredient, a, b); }
    }
    return out;
  }
  for (const [from, ingredient, to] of usable(hasItem)) {
    potions.add(from); potions.add(to);
    for (const b of bottles)
      add(`create:automatic_brewing/${b}/${to}_from_${from}_${ingredient}`, 'minecraft:'+ingredient, potionFluidId(b, 'minecraft:'+from), potionFluidId(b, 'minecraft:'+to));
  }
  for (const [from, ingredient, to] of containers.filter(([, i]) => hasItem('minecraft:'+i)))
    for (const p of potions)
      add(`create:automatic_brewing/${to}/${p}_from_${from}`, 'minecraft:'+ingredient, potionFluidId(from, 'minecraft:'+p), potionFluidId(to, 'minecraft:'+p));
  return out;
}

/** "迅捷药水（延长）", "喷溅型力量药水 II": the vanilla bottle item's name for the potion, with its level. */
/** Entries in the language table that hold an exported potion's key suffix, so names follow the game for mods' potions. */
export const POTION_NAME_KEY = 'blueprint-viewer.potion_key.';
export function potionName(id:string, names:Record<string,string>):string|undefined {
  const p = parsePotionFluid(id) ?? parsePotionItem(id);
  if (!p) return;
  // The exported table gives each potion's language key (POTION_NAME_KEY); without it, the registry path is the usual key.
  const path = p.potion.replace(/^[^:]*:/, ''), base = path.replace(/^(?:long|strong)_|_(?:long|strong)$/g, '');
  const item = p.bottle === 'regular' ? 'potion' : p.bottle+'_potion', key = names[POTION_NAME_KEY+p.potion] ?? base;
  const name = names[`item.minecraft.${item}.effect.${key}`] ?? names[`item.minecraft.${item}.effect.${base}`] ?? names[`item.minecraft.${item}`]+'（'+base+'）';
  // Long and strong variants share their base potion's name in the game; mark them as vanilla's ids are marked.
  return name+(/^long_|_long$/.test(path) ? '（延长）' : /^strong_|_strong$/.test(path) ? ' II' : '');
}

// Effect colours (vanilla MobEffects); potions without effects use the water bottle colour.
const colors:Record<string,number> = {
  night_vision:0xC2FF66, invisibility:0xF6F6F6, leaping:0xFDFF84, fire_resistance:0xFF9900, swiftness:0x33EBFF, slowness:0x8BAFE0,
  turtle_master:0x8D82E6, water_breathing:0x98DAC0, healing:0xF82423, harming:0xA9656A, poison:0x87A363, regeneration:0xCD5CAB,
  strength:0xFFC700, weakness:0x484D48, luck:0x59C106, slow_falling:0xF3CFB9, wind_charged:0xBDC9FF, weaving:0x78695A, oozing:0x99FFA3, infested:0x8C9B8C,
};
export function potionColor(potion:string, exported?:ReadonlyMap<string,number>) {
  return exported?.get(potion) ?? colors[potion.replace(/^minecraft:/, '').replace(/^(?:long|strong)_|_(?:long|strong)$/g, '')] ?? 0x385DC6;
}
