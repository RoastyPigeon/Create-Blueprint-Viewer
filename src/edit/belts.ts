import type { Blueprint, Block } from '../blueprint.ts';
import { isAir } from '../blueprint.ts';
import { directions, axisOf, offset } from '../neighborhood.ts';
import { compound, byte, int, position } from './tags.ts';
import type { Cell } from './history.ts';
import type { Vec } from './region.ts';
import { beside } from './placement.ts';
import type { Tag } from '../nbt.ts';
import { beltController } from '../saved-position.ts';

type At = (pos: Vec) => Block | undefined;
export function beltTarget(bp: Blueprint, b: Block, side: number) {
  return bp.palette[b.state]?.name === 'create:shaft' ? ([...b.pos] as Vec) : beside(b.pos, side);
}

export function beltCells(bp: Blueprint, at: At, a: Vec, b: Vec, shift: Vec): Cell[] {
  const [x, y, z] = b.map((n, i) => n - a[i]),
    span = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (!span || (x && z) || (y && (x || z) && Math.abs(y) !== Math.abs(x || z)))
    throw Error('请选择同一直线、竖直线或 45° 斜线上的另一端。');
  if (span > 20) throw Error('两端距离超过 20 格。');
  const stateAt = (p: Vec) => {
    const block = at(p);
    return block && bp.palette[block.state];
  };
  const shaft = [stateAt(a), stateAt(b)].find((s) => s?.name === 'create:shaft')?.properties.axis;
  const vertical = !x && !z,
    sideways = shaft === 'y';
  const axis = vertical ? (shaft ?? 'x') : sideways ? 'y' : x ? 'z' : 'x';
  if (sideways && y) throw Error('竖轴只能连接同高度的侧向传送带。');
  const facing = vertical
    ? axis === 'x'
      ? y > 0
        ? 'south'
        : 'north'
      : y > 0
        ? 'east'
        : 'west'
    : x
      ? x > 0
        ? 'east'
        : 'west'
      : z > 0
        ? 'south'
        : 'north';
  const slope = vertical
    ? 'vertical'
    : sideways
      ? 'sideways'
      : y > 0
        ? 'upward'
        : y < 0
          ? 'downward'
          : 'horizontal';
  const root = a.map((v, i) => v - shift[i]) as Vec;
  const result: Cell[] = [];
  for (let i = 0; i <= span; i++) {
    const pos = a.map((v, j) => v + i * Math.sign(b[j] - v)) as Vec,
      s = stateAt(pos);
    if (
      (s && !isAir(s) && !(s.name === 'create:shaft' && s.properties.axis === axis)) ||
      s?.name === 'minecraft:structure_void'
    )
      throw Error('路线被占用或轴向不符（' + pos.join(' / ') + '）。');
    const part = i === 0 ? 'start' : i === span ? 'end' : s?.name === 'create:shaft' ? 'pulley' : 'middle';
    result.push({
      pos,
      state: {
        name: 'create:belt',
        properties: { part, facing, slope, waterlogged: 'false', casing: 'false' },
      },
      nbt: compound('create:belt', {
        Index: int(i),
        Length: int(span + 1),
        IsController: byte(i === 0),
        Controller: position(root),
        Casing: { type: 8, value: 'NONE' },
        NeedsSpeedUpdate: byte(true),
      }),
    });
  }
  return result;
}
export function beltLine(bp: Blueprint, b: Block, at: At) {
  const { facing, slope, part } = bp.palette[b.state].properties;
  const d = directions[facing];
  if (!d) return [{ block: b, pos: b.pos, shaft: undefined }];
  const step: Vec =
    slope === 'vertical'
      ? [0, d[0] + d[2], 0]
      : [d[0], slope === 'upward' ? 1 : slope === 'downward' ? -1 : 0, d[2]];
  const blocks = [b];
  for (const dir of [1, -1]) {
    let p = b.pos,
      prev = part;
    const end = dir === 1 ? 'end' : 'start';
    while (prev !== end && blocks.length < 4096) {
      p = offset(
        p,
        step.map((n) => n * dir)
      );
      const next = at(p);
      if (!next) break;
      const s = bp.palette[next.state];
      if (
        s.name !== 'create:belt' ||
        s.properties.facing !== facing ||
        s.properties.slope !== slope ||
        s.properties.part === (dir === 1 ? 'start' : 'end') ||
        beltController(next) !== beltController(b)
      )
        break;
      blocks.push(next);
      prev = s.properties.part;
    }
  }
  return blocks.map((block) => ({
    block,
    pos: block.pos,
    shaft:
      bp.palette[block.state].properties.part === 'middle'
        ? undefined
        : {
            name: 'create:shaft',
            properties: {
              axis: slope === 'sideways' ? 'y' : axisOf(facing) === 'x' ? 'z' : 'x',
              waterlogged: 'false',
            },
          },
  }));
}

// The clicked endpoint is first in beltLine. Keep the original facing even
// when extending the start towards negative coordinates.
export function resizeBelt(bp: Blueprint, at: At, end: Block, shorten: boolean, shift: Vec): Cell[] {
  const state = bp.palette[end.state];
  const head = state.properties.part === 'start';
  if (state.name !== 'create:belt' || (!head && state.properties.part !== 'end'))
    throw Error('请对准传送带的端轴。');
  const line = beltLine(bp, end, at).map((c) => c.block);
  if (line.length < 2 || bp.palette[line.at(-1)!.state].properties.part !== (head ? 'end' : 'start'))
    throw Error('传送带两端不完整。');
  if (shorten && line.length <= 2) throw Error('传送带至少需要两格。');
  if (!shorten && line.length >= 21) throw Error('两端距离不能超过 20 格。');
  const extra = end.pos.map((x, i) => 2 * x - line[1].pos[i]) as Vec;
  if (!shorten) {
    const b = at(extra);
    if (b && (!isAir(bp.palette[b.state]) || bp.palette[b.state].name === 'minecraft:structure_void'))
      throw Error('延长方向被占用（' + extra.join(' / ') + '）。');
    line.unshift({ pos: extra, state: -1 });
  } else line.shift();
  if (!head) line.reverse();
  const root = line[0].pos.map((x, i) => x - shift[i]) as Vec;
  const cells = line.map((b, i): Cell => {
    const original = bp.palette[b.state],
      p = original?.properties;
    const part =
      i === 0 ? 'start' : i === line.length - 1 ? 'end' : p?.part === 'pulley' ? 'pulley' : 'middle';
    const tags = { ...(b.nbt?.type === 10 ? (b.nbt.value as Record<string, Tag>) : {}) };
    if (head && i === 0 && end.nbt?.type === 10) {
      const old = end.nbt.value as Record<string, Tag>;
      if (old.Inventory) tags.Inventory = old.Inventory;
    }
    if (head && !shorten && i === 1) delete tags.Inventory;
    return {
      pos: b.pos,
      state: {
        name: state.name,
        properties: { ...state.properties, casing: 'false', waterlogged: 'false', ...p, part },
      },
      nbt: compound(state.name, {
        Casing: { type: 8, value: 'NONE' },
        ...tags,
        Index: int(i),
        Length: int(line.length),
        Controller: position(root),
        IsController: byte(i === 0),
        NeedsSpeedUpdate: byte(true),
      }),
    };
  });
  if (shorten) cells.push({ pos: end.pos, state: { name: 'minecraft:air', properties: {} } });
  return cells;
}
