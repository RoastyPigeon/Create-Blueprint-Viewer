import {machineRecipes} from './processing-efficiency.ts';
import type {RecipeEntry,Stack} from './recipe-reader.ts';
import type {Blueprint,Block} from './blueprint.ts';
/**
 * [块] 效率模式里给机器选的配方
 * 负责: 某台机器能选哪些配方种类；选中配方后每次加工的期望产物；搅拌器配方要求加热时检查工作盆下方的烈焰人燃烧室
 * 接入: 效率计算（kinetic-efficiency-view.ts）读 `EfficiencySettings.picks`；选择界面在 recipe-book.ts 的 pick 模式
 * 别用于: 机器周期本身的计算（仍在 kinetic-efficiency-view.ts / processing-efficiency.ts）
 * 依据: processing-efficiency.ts 的机器与配方种类对应；Create HeatCondition（加热要求 FADING / KINDLED 以上，超级加热要求 SEETHING）
 * 关键词: 选配方 机器配方 期望产物 概率 加热 烈焰人燃烧室
 */

/** Recipe types a machine block can run, e.g. the press: pressing and compacting. Empty for blocks without a choice. */
export function pickableTypes(blockId:string):string[] {
  if (!blockId.startsWith('create:')) return [];
  const id = blockId.slice(7);
  // The crushing controller is what the efficiency view computes for a pair of wheels.
  const types = machineRecipes[id === 'crushing_wheel' ? 'crushing_wheel_controller' : id] ?? [];
  // Crafters run on their own grid timing; their recipe does not change the rate.
  return id === 'mechanical_crafter' ? [] : types.filter(t => !t.startsWith('minecraft:crafting'));
}

export interface ExpectedOutput {stack:Stack; /** Average amount per recipe run: count × chance. */ perRun:number}
/** What one run of the recipe gives on average; chance outputs count by their chance. */
export function expectedOutputs(r:RecipeEntry):ExpectedOutput[] {
  return r.outputs.filter(s => !s.tag).map(stack => ({stack, perRun: stack.count*stack.chance}));
}

/** Heat the recipe asks for, checked against the blaze burner under the basin under the mixer; undefined when fine. */
export function heatWarning(bp:Blueprint, mixer:Block, heat:string|undefined, at:(pos:Block['pos'])=>Block|undefined):string|undefined {
  if (!heat || heat === 'none') return;
  const [x, y, z] = mixer.pos;
  const basin = at([x, y-2, z]), burner = at([x, y-3, z]);
  const need = heat === 'superheated' ? '超级加热' : '加热';
  if (!basin || bp.palette[basin.state].name !== 'create:basin') return `配方要求${need}，但搅拌器下方两格不是工作盆`;
  const state = burner && bp.palette[burner.state];
  if (!state || !/^create:(?:lit_)?blaze_burner$/.test(state.name)) return `配方要求${need}，工作盆下方没有烈焰人燃烧室`;
  if (state.name === 'create:lit_blaze_burner') return `配方要求${need}，但下方是没有烈焰人的燃烧室（只能点火，不算加热）`;
  const level = state.properties.blaze;
  if (level === 'none') return `配方要求${need}，燃烧室里没有烈焰人`;
  // Smouldering: a blaze with no fuel, which Create counts as no heat.
  if (level === 'smouldering' || !level) return `配方要求${need}，燃烧室在闷烧（没有燃料），不算加热`;
  if (heat === 'superheated' && level !== 'seething') return '配方要求超级加热：燃烧室要喂烈焰蛋糕';
  return;
}
