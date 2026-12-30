import type { MultiblockRule } from '../multiblock-rules.ts';

// Addon rendering only. Placement dimensions come from the active catalog.
export const addonControllers: Readonly<Record<string, MultiblockRule>> = {
  'createdieselgenerators:bulk_fermenter': {
    group: 'controller',
    axis: () => 'y',
    length: 'Height',
    orientation: 'standard',
    cull: 'all',
    assemblyNote: '按保存的组合关系显示连接外观；不重新计算组装。',
    texture: (_, __, path) =>
      /\/bulk_fermenter\/(side|top)\.png$/.test(path)
        ? { target: path.replace('.png', '_connected.png'), size: 4, layout: 'rectangle' }
        : undefined,
  },
};
