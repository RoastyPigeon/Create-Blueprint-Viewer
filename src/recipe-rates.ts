import {defaultEfficiency,efficiencyRates,type WorkTarget} from './kinetic-efficiency-view.ts';
import type {RecipeEntry} from './recipe-reader.ts';
import type {Block} from './blueprint.ts';
import type {TreeNode} from './recipe-tree.ts';
/**
 * [块] 配方树的机器数量
 * 负责: 给定每分钟要多少个最终产物和转速，按配方树每一步要跑的次数，算出每种机械动力机器要几台
 * 接入: `machineNeeds(exactTree, perMinute, rpm, version)`；树用 `buildTree(..., 1, prefs, {exact:true})` 建（根跑 1 次时各步的次数）
 * 别用于: 单台机器的节拍本身（kinetic-efficiency-view.ts 的 efficiencyRates，tests/game-cadence.test.ts 是实测基准）
 * 依据: docs/RECIPE-BOOK.md「和效率模式的关系」；效率数字必须有实测来源，没测过的机器只说明原因、不给数
 * 关键词: 机器数量 台数 速率 每分钟 转速 产能 差多少
 */

/** A recipe type and the machine that runs it, with what the machine works on (a press over a basin compacts). */
const runners:Record<string,{machine:string; target?:WorkTarget; props?:Record<string,string>}> = {
  'create:pressing':{machine:'mechanical_press'},
  'create:compacting':{machine:'mechanical_press', target:'basin'},
  'create:mixing':{machine:'mechanical_mixer'},
  'create:cutting':{machine:'mechanical_saw', props:{facing:'up'}},
  'minecraft:stonecutting':{machine:'mechanical_saw', props:{facing:'up'}},
  'create:milling':{machine:'millstone'},
  'create:crushing':{machine:'crushing_wheel_controller'},
  'create:deploying':{machine:'deployer'},
  'create:item_application':{machine:'deployer'},
  'create:sandpaper_polishing':{machine:'deployer'},
  'create:filling':{machine:'spout'},
  'create:emptying':{machine:'item_drain'},
};
/** Why a recipe type gets no machine count. */
const reasons:Record<string,string> = {
  'minecraft:crafting':'工作台：手工合成，不按台数算',
  'minecraft:crafting_shaped':'工作台：手工合成，不按台数算',
  'minecraft:crafting_shapeless':'工作台：手工合成，不按台数算',
  'create:mechanical_crafting':'动力合成器：快慢取决于网格大小和传递路线，未测',
  'create:sequenced_assembly':'序列组装：一条线上多台机器接力，未测',
  'create:splashing':'鼓风机：按气流里同时停留的物品算，不按台数算',
  'create:haunting':'鼓风机：按气流里同时停留的物品算，不按台数算',
  'minecraft:smelting':'熔炉 / 鼓风机：未测',
  'minecraft:blasting':'高炉 / 鼓风机：未测',
  'minecraft:smoking':'烟熏炉 / 鼓风机：未测',
};
export const machineId = (type:string) => runners[type] ? 'create:'+runners[type].machine : undefined;

/** Recipe runs per second one machine manages, from the efficiency mode's timings (the recipe's own time where it has one). */
export function runsPerMachine(r:RecipeEntry, rpm:number, version?:string):{perSecond:number; detail:string}|{reason:string} {
  const run = runners[r.type];
  if (!run) return {reason:reasons[r.type] ?? '这种加工未测'};
  const block = {pos:[0,0,0], state:0} as unknown as Block;
  const [rate] = efficiencyRates({name:'create:'+run.machine, properties:run.props ?? {}}, rpm, {...defaultEfficiency, version, picks:new Map([[block, r]])}, block, undefined, run.target ?? 'belt');
  if (!rate || rate.perSecond === undefined || !(rate.perSecond > 0)) return {reason:rate?.detail ? '这个转速下'+rate.detail : '这个转速下不工作'};
  return {perSecond:rate.perSecond, detail:rate.detail};
}

export interface MachineNeed {
  /** Block id of the machine. */
  machine:string;
  /** Recipe runs per second wanted, all steps on this machine together. */
  runs:number;
  /** Machines needed (a fraction: 2.3 means 3 to keep up). */
  count:number;
  /** Each step on it: item, runs per second, what one machine does. */
  steps:{key:string; type:string; runs:number; perMachine:number; detail:string}[];
}
export interface MachinePlan {needs:MachineNeed[]; skipped:{key:string; type:string; reason:string}[]}

/** Integer station counts for building and a separate fractional load for inspection. */
export function machineCounts(count:number,have=0) {
  const nearest=Math.round(count);
  // Remove floating-point noise at an exact multiple, but any real positive demand needs a machine.
  const whole=count>0 && nearest>0 && Math.abs(count-nearest)<1e-9 ? nearest : Math.ceil(count);
  const rounded=Number(count.toFixed(4));
  const load=rounded<whole && Number.isInteger(rounded) ? '略高于 '+rounded : String(rounded);
  return {whole,have,short:Math.max(0,whole-have),load};
}

/**
 * Machines for `perMinute` of the root product. `tree` is built with exact amounts for one run of the root recipe, so
 * every node's crafts are its runs per root run.
 */
export function machineNeeds(tree:TreeNode, perMinute:number, rpm:number, version?:string):MachinePlan {
  const needs = new Map<string,MachineNeed>(), skipped = new Map<string,{key:string; type:string; reason:string}>();
  if (!tree.recipe || !(tree.amount > 0) || !(perMinute > 0)) return {needs:[], skipped:[]};
  const rootRuns = perMinute/60/tree.amount*tree.crafts;
  const walk = (n:TreeNode) => {
    if (n.recipe && n.crafts > 0) {
      const runs = n.crafts*rootRuns, m = runsPerMachine(n.recipe, rpm, version);
      if ('reason' in m) { if (!skipped.has(n.key+'|'+n.recipe.type)) skipped.set(n.key+'|'+n.recipe.type, {key:n.key, type:n.recipe.type, reason:m.reason}); }
      else {
        const id = machineId(n.recipe.type)!;
        // A basin press cannot also be counted as a pressing line.
        const pool = id+'|'+(runners[n.recipe.type].target??'belt');
        const need = needs.get(pool) ?? {machine:id, runs:0, count:0, steps:[]};
        need.runs += runs; need.count += runs/m.perSecond;
        const same = need.steps.find(s => s.key === n.key && s.type === n.recipe!.type);
        if (same) same.runs += runs; else need.steps.push({key:n.key, type:n.recipe.type, runs, perMachine:m.perSecond, detail:m.detail});
        needs.set(pool, need);
      }
    }
    n.children.forEach(walk);
  };
  walk(tree);
  return {needs:[...needs.values()].sort((a,b) => b.count-a.count), skipped:[...skipped.values()]};
}
