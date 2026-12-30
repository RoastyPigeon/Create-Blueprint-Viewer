import { isAir, type Blueprint, type Block } from '../blueprint.ts';

export function blankBlueprint(name: string, dataVersion: number): Blueprint {
  const title = name
    .trim()
    .replace(/\.nbt$/i, '')
    .trim();
  if (!title || /[\\/:*?"<>|\x00-\x1f]/.test(title) || /[.]$/.test(title))
    throw Error('请输入有效的蓝图名称，不能包含文件路径或特殊符号。');
  return {
    name: title + '.nbt',
    fromScratch: true,
    dataVersion,
    size: [1, 1, 1],
    blocks: [],
    palette: [],
    warnings: [],
    entities: 0,
  };
}

// The working origin supports undo across expansions. Only normalize the exported
// copy. Create's Controller/LastKnownPos pairs stay in their shared source frame.
export function machineBounds(bp: Blueprint) {
  if (!bp.blocks.length) throw Error('请先放置至少一个方块。');
  type Vec = Block['pos'];
  const min: Vec = [...bp.size],
    max: Vec = [0, 0, 0];
  function include(a: Vec, b?: Vec) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], a[i]);
      max[i] = Math.max(max[i], b ? b[i] : a[i] + 1);
    }
  }
  for (const b of bp.blocks) if (bp.fromScratch || !isAir(bp.palette[b.state])) include(b.pos);
  if (max.some((v, i) => v <= min[i])) throw Error('没有可以框选的方块。');
  for (const g of bp.glue ?? []) include(g.min, g.max);
  return { min, size: max.map((v, i) => v - min[i]) as Vec };
}
export function exportBounds(bp: Blueprint): Blueprint {
  if (!bp.fromScratch) return bp;
  const { min, size } = machineBounds(bp);
  type Vec = Block['pos'];
  const move = (p: Vec) => p.map((v, i) => v - min[i]) as Vec;
  return {
    ...bp,
    size,
    blocks: bp.blocks.map((b) => ({ ...b, pos: move(b.pos) })),
    glue: bp.glue?.map((g) => ({ ...g, min: move(g.min), max: move(g.max) })),
  };
}
