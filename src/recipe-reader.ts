/**
 * [块] 配方读取（统一格式）
 * 负责: 把各模组写法不同的配方 JSON 读成同一种结构：原料格、产物、耗时、加热等，并标明每部分是确定、推测还是未识别
 * 接入: `readRecipe(id, json, registry?)`；结果交给 recipe-index.ts 建索引
 * 别用于: 效率模式的现有计算（仍用 processing-efficiency.ts 的 readRecipes，换用时另行核对）
 * 依据: 原版与 Create 的配方字段；导出模组的 viewer_fallback / pattern_width；ATM10 导出包 298 种配方类型的常见字段名
 * 关键词: 配方 原料 产物 推测 未识别 字段 格式
 */
import {potionFluidId,potionFromData,potionItemId,parsePotionItem} from './potion-mixing.ts';

/** known: built-in rules (vanilla, Create, exporter fallback); guessed: common field names on other mods' recipes; unknown: nothing readable. */
export type Certainty = 'known'|'guessed'|'unknown';
/**
 * kind: a resource that is neither item nor fluid. 'other' = an id with an amount that the registry knows as neither
 * (e.g. Mekanism gases); named kinds (FE built in, others player-defined) come from the template layer.
 */
export interface Stack {id:string; tag:boolean; fluid:boolean; kind?:string; count:number; chance:number; components?:Record<string,unknown>}
/** One input position; several options mean any one of them. An empty grid cell has no options. */
export interface Slot {options:Stack[]}
export interface RecipeEntry {
  id:string; type:string;
  inputs:Slot[]; outputs:Stack[];
  inputCertainty:Certainty; outputCertainty:Certainty;
  duration?:number; durationCertainty?:Certainty;
  heat?:string;
  grid?:{width:number;height:number};
  /** Exporter could only write ingredients and result. */
  simplified:boolean;
  conditional:boolean;
  /** Made by the game's code rather than read from a recipe file (brewing, Create's automatic shapeless / packing, generic filling / emptying, axe stripping). */
  origin?:'brewing'|'shapeless'|'packing'|'filling'|'emptying'|'stripping';
  /** Top-level fields nothing above understood, for templates and for showing the raw recipe. */
  unread:string[];
  /**
   * Sequenced assembly: the steps of one loop, each with what it adds besides the item being assembled. `inputs`
   * above already holds every step's additions times `loops`, so totals need nothing from here.
   */
  sequence?:{type:string; inputs:Slot[]; duration?:number; kept?:boolean}[];
  loops?:number;
  /** Sequenced assembly: what goes in at the start (the other inputs are the steps' additions). */
  base?:Slot[];
  /** The half-made item that goes round the loop. */
  transitional?:Stack;
}
export interface Registry {items:ReadonlySet<string>; fluids:ReadonlySet<string>}

const builtIn = new Set(['minecraft','create']);
const ignored = new Set(['type','group','category','show_notification','conditions','neoforge:conditions','fabric:load_conditions',
  'forge:conditions','viewer_fallback','serializer','pattern_width','pattern_height','experience','keepHeldItem','keep_held_item']);
const knownInputs = ['ingredients','ingredient','template','base','addition'];
const singleInputs = new Set(['ingredient','template','base','addition']);
const knownOutputs = ['results','result'];
const knownDuration = ['processing_time','processingTime','processingtime','cookingtime','cooking_time'];
// Substrings: input0, item_input, fluidInput, lower_input, ingredient1; whole names for the rest. Inputs are tried first.
const guessedInput = /input|ingredient|catalyst|reagent|^(?:materials?|sources?|fluids?|pedestal_?items|additives|cast|mold|tool)$/i;
const guessedOutput = /output|result|product|secondar|^drops?$/i;
const guessedDuration = /^(?:time|duration|ticks|process_?time|processing_?ticks|craft_?time|crafting_?time|recipe_?time|cook_?time)$/i;

const num = (v:unknown) => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const qualified = (id:string) => id.includes(':') ? id : 'minecraft:'+id;

function stacks(v:unknown, registry:Registry|undefined, fluidHint=false):Stack[] {
  if (v == null) return [];
  if (typeof v === 'string') {
    const tag = v.startsWith('#');
    return [{id:qualified(tag ? v.slice(1) : v), tag, fluid:fluidHint, count:1, chance:1}];
  }
  if (Array.isArray(v)) return v.flatMap(x => stacks(x, registry, fluidHint));
  if (typeof v !== 'object') return [];
  const o = v as Record<string, any>;
  const count = num(o.count) ?? num(o.amount) ?? num(o['#']) ?? num(o.Count);
  const chance = num(o.chance) ?? num(o.probability) ?? 1;
  const fluidish = fluidHint || 'fluid' in o || 'fluid_tag' in o || 'fluids' in o || /fluid/.test(String(o.type ?? ''));
  // Wrappers around one stack, with the count or chance often outside: {ingredient:{...}, amount}, {basePredicate, count},
  // {item:{id, count}}, {output:{item}, chance}, {tag:{tag, count}}, NeoForge's {base, subtracted}, Create's {fluid_ingredient}
  for (const inner of ['ingredient','fluid_ingredient','stack','item_stack','fluid_stack','fluidStack','basePredicate','base','object','item','tag','fluid','result','output','resource','block'])
    if (o[inner] && typeof o[inner] === 'object') {
      return stacks(o[inner], registry, fluidish || inner.startsWith('fluid'))
        .map(s => ({...s, count: count ?? s.count, chance: chance === 1 ? s.chance : chance}));
    }
  let found:Stack[] = [];
  const make = (id:string, tag:boolean, fluid:boolean):Stack => {
    const isFluid = fluid || (!tag && registry ? registry.fluids.has(qualified(id)) && !registry.items.has(qualified(id)) : false)
      || (!tag && !registry && o.amount !== undefined && o.count === undefined && !('item' in o));
    const s:Stack = {id:qualified(id), tag, fluid:isFluid, count:count ?? 1, chance};
    if (!tag && !isFluid && registry && !registry.items.has(s.id) && o.amount !== undefined && o.count === undefined) s.kind = 'other';
    if (o.components && typeof o.components === 'object') s.components = o.components;
    // Create's potion fluid carries the potion in its data; each potion is its own entry in the book.
    if (isFluid && !tag && s.id === 'create:potion') { const p = potionFromData(o.components) ?? potionFromData(o.nbt); if (p) s.id = potionFluidId(p.bottle, p.potion); }
    // Potion bottles likewise: one entry per potion (the bottle type comes from the item).
    const bottle = !isFluid && !tag ? parsePotionItem(s.id+'@x') : undefined;
    if (bottle) { const p = potionFromData(o.components) ?? potionFromData(o.nbt); if (p) s.id = potionItemId(bottle.bottle, p.potion); }
    return s;
  };
  if (typeof o.tag === 'string') found.push(make(o.tag, true, fluidish && !('item' in o)));
  if (typeof o.fluid_tag === 'string') found.push(make(o.fluid_tag, true, true));
  if (typeof o.item === 'string') found.push(make(o.item, false, false));
  if (typeof o.fluid === 'string') found.push(o.fluid.startsWith('#') ? make(o.fluid.slice(1), true, true) : make(o.fluid, false, true));
  if (typeof o.id === 'string') found.push(make(o.id, false, fluidish));
  for (const list of ['items','fluids','values','children'])
    if (o[list] !== undefined) found = found.concat(stacks(o[list], registry, list === 'fluids' || fluidish)
      .map(s => ({...s, count: count ?? s.count, components: s.components ?? (o.components && typeof o.components === 'object' ? o.components : undefined)})));
  return found;
}

function slotsOf(v:unknown, registry:Registry|undefined, fluidHint=false):Slot[] {
  if (Array.isArray(v)) return v.map(x => ({options: stacks(x, registry, fluidHint)}));
  if (v == null) return [];
  const one = stacks(v, registry, fluidHint);
  // An object of named slots, e.g. {top, middle, bottom}
  if (!one.length && typeof v === 'object') return Object.values(v).filter(x => x && typeof x === 'object').map(x => ({options: stacks(x, registry, fluidHint)})).filter(s => s.options.length);
  return [{options: one}];
}

/** Shaped JSON: pattern rows plus a key from symbol to ingredient. */
function shaped(o:Record<string,any>, registry:Registry|undefined):{slots:Slot[];grid:{width:number;height:number}}|undefined {
  if (!Array.isArray(o.pattern) || !o.key || typeof o.key !== 'object') return;
  const rows = o.pattern.filter((r:unknown) => typeof r === 'string') as string[];
  const width = Math.max(0, ...rows.map(r => r.length));
  const slots:Slot[] = [];
  for (const row of rows) for (let i = 0; i < width; i++) {
    const symbol = row[i] ?? ' ';
    slots.push({options: symbol === ' ' ? [] : stacks(o.key[symbol], registry)});
  }
  return {slots, grid:{width, height:rows.length}};
}

const worse = (a:Certainty|undefined, b:Certainty):Certainty => !a ? b : a === 'unknown' || b === 'unknown' ? 'unknown' : a === 'guessed' || b === 'guessed' ? 'guessed' : 'known';

export function readRecipe(id:string, json:unknown, registry?:Registry):RecipeEntry|undefined {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return;
  const o = json as Record<string, any>;
  if (typeof o.type !== 'string') return;
  const type = qualified(o.type);
  const simplified = o.viewer_fallback === true;
  // A world export names the serializer separately: a mod's own format under a vanilla recipe type is not vanilla.
  const format = typeof o.serializer === 'string' ? qualified(o.serializer) : type;
  const trusted = simplified || builtIn.has(format.split(':')[0]);
  const used = new Set<string>();
  let inputs:Slot[] = [], outputs:Stack[] = [], grid:RecipeEntry['grid'];
  let inputCertainty:Certainty|undefined, outputCertainty:Certainty|undefined;
  let duration:number|undefined, durationCertainty:Certainty|undefined;

  // A whole recipe wrapped by another (copy components, keep the container): read the inner one, as a guess.
  for (const key of ['recipe','baseRecipe','base_recipe']) {
    const inner = o[key];
    if (!inner || typeof inner !== 'object' || Array.isArray(inner)) continue;
    const read = readRecipe(id, {type, ...inner}, registry);
    if (!read || (!read.inputs.length && !read.outputs.length)) continue;
    const rest = readRecipe(id, Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)), registry)!;
    return {...read, inputCertainty: read.inputs.length ? 'guessed' : read.inputCertainty, outputCertainty: read.outputs.length ? 'guessed' : read.outputCertainty,
      unread: [...rest.unread, ...read.unread], conditional: read.conditional || rest.conditional, simplified};
  }
  // Sequenced assembly (Create and add-ons that copy it): read every step as a recipe of its own; the transitional item is not an input.
  let sequence:RecipeEntry['sequence'], loops:number|undefined, transitional:Stack|undefined, stepCertainty:Certainty|undefined;
  if (Array.isArray(o.sequence) && o.sequence.some((s:unknown) => s && typeof s === 'object')) {
    transitional = stacks(o.transitionalItem ?? o.transitional_item, registry)[0];
    loops = Math.max(1, Math.round(num(o.loops) ?? 1));
    sequence = [];
    o.sequence.forEach((step:unknown, n:number) => {
      const read = step && typeof step === 'object' && !Array.isArray(step) ? readRecipe(id+'#'+n, step, registry) : undefined;
      if (!read) return;
      const extra = read.inputs.filter(sl => sl.options.length && !sl.options.some(s => transitional && !s.tag && s.id === transitional.id));
      // A deployer told to keep its held item (keepHeldItem) uses it every loop without using it up.
      const st = step as Record<string,unknown>, kept = st.keepHeldItem === true || st.keep_held_item === true;
      sequence!.push({type:read.type, inputs:extra, duration:read.duration, ...(kept ? {kept} : {})});
      stepCertainty = worse(stepCertainty, read.inputCertainty);
    });
    for (const k of ['sequence','loops','transitionalItem','transitional_item']) used.add(k);
  }
  const pattern = shaped(o, registry);
  if (pattern) { inputs = pattern.slots; grid = pattern.grid; used.add('pattern').add('key'); inputCertainty = trusted ? 'known' : 'guessed'; }
  for (const key of Object.keys(o)) {
    if (used.has(key) || ignored.has(key)) continue;
    const standard = knownInputs.includes(key) || knownOutputs.includes(key) || knownDuration.includes(key);
    const certainty:Certainty = standard && trusted ? 'known' : 'guessed';
    if (!pattern && (knownInputs.includes(key) || guessedInput.test(key))) {
      // A list under a single-ingredient field (vanilla `ingredient`, smithing's `template` / `base` / `addition`) is one
      // slot taking any of them, as in "smelt any iron tool into a nugget"; under `ingredients` each entry is a slot.
      const single = singleInputs.has(key) && Array.isArray(o[key]);
      const slots = single ? [{options: stacks(o[key], registry, /fluid/i.test(key))}] : slotsOf(o[key], registry, /fluid/i.test(key));
      if (slots.some(s => s.options.length) || Array.isArray(o[key])) {
        inputs = inputs.concat(slots); used.add(key); inputCertainty = worse(inputCertainty, certainty);
      }
    } else if (knownOutputs.includes(key) || guessedOutput.test(key)) {
      const found = slotsOf(o[key], registry, /fluid/i.test(key)).flatMap(s => s.options);
      if (found.length) { outputs = outputs.concat(found); used.add(key); outputCertainty = worse(outputCertainty, certainty); }
    } else if ((knownDuration.includes(key) || guessedDuration.test(key)) && num(o[key]) !== undefined) {
      duration = num(o[key]); used.add(key); durationCertainty = certainty;
    } else if ((key === 'heat_requirement' || key === 'heatRequirement') && typeof o[key] === 'string') {
      used.add(key);
    }
  }
  if (simplified && typeof o.pattern_width === 'number' && typeof o.pattern_height === 'number')
    grid = {width:o.pattern_width, height:o.pattern_height};
  let base:Slot[]|undefined;
  if (sequence) {
    base = inputs;
    inputs = inputs.concat(sequence.filter(st => !st.kept).flatMap(st => st.inputs.map(sl => ({options: sl.options.map(s => ({...s, count: s.count*loops!}))}))));
    if (stepCertainty) inputCertainty = worse(inputCertainty, stepCertainty);
    // The results' chances are weights: one of them comes out, picked by weight (SequencedAssemblyRecipe.rollResult).
    const total = outputs.reduce((sum, s) => sum+s.chance, 0);
    if (outputs.length > 1 && total > 0) outputs = outputs.map(s => ({...s, chance: s.chance/total}));
  }
  const unread = Object.keys(o).filter(k => !used.has(k) && !ignored.has(k));
  return {
    ...(sequence ? {sequence, loops, transitional, base} : {}),
    id, type, inputs, outputs, grid, simplified,
    inputCertainty: inputCertainty ?? (inputs.length || !unread.length ? 'known' : 'unknown'),
    outputCertainty: outputCertainty ?? (outputs.length ? 'known' : 'unknown'),
    duration, durationCertainty,
    heat: typeof (o.heat_requirement ?? o.heatRequirement) === 'string' ? (o.heat_requirement ?? o.heatRequirement) : undefined,
    conditional: !!(o.conditions?.length || o['neoforge:conditions']?.length),
    unread,
  };
}
