import type { Topic } from './catalog.ts';

// The selector identifies the lesson action, not a control on the player's blueprint.
// Start on the operation being taught even if earlier steps are added or removed.
export const practiceLinks: readonly [string, Topic, string][] = [
  ['动力从哪', 'power', '[data-mode=power]'],
  ['红石信号', 'redstone', '[data-mode=redstone]'],
  ['物品往哪', 'transport', '[data-mode=transport]'],
  ['动态结构', 'dynamic', '[data-mode=dynamic]'],
  ['加工效率', 'efficiency', '[data-mode=efficiency]'],
  ['剖开', 'view', '#slice-mode'],
  ['指定方块', 'view', '#block-browser input[type=search]'],
  ['藏起来', 'view', '#hidden-blocks'],
  ['隐藏方块', 'view', '#selected-actions'],
  ['批量', 'batch', '.edit-open'],
  ['复制', 'copy', '.edit-open'],
  ['漫游', 'walk', '#walk-mode'],
  ['工序包', 'recipe', '.rt-main .rt-refold'],
  ['查询配方', 'recipe', '#library-recipes'],
  ['仓储网络', 'links', '#network-toggle'],
  ['动力臂', 'links', '#link-mode'],
  ['恢复编辑', 'project', '#edit-more'],
];

export function exampleForGuide(title: string) {
  const match = practiceLinks.find(([text]) => title.includes(text));
  if (match) return { course: match[1], from: match[2] };
}
