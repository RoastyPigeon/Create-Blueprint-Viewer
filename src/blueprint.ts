import {readBlueprintEntities,type BlueprintEntities} from './blueprint-entities.ts';
import { readNBT, plain, type Tag } from './nbt.ts';
export interface State { name: string; properties: Record<string, string> }
export interface Block { pos: [number, number, number]; state: number; nbt?: Tag }
export interface Blueprint extends Partial<BlueprintEntities> { fromScratch?:true; name: string; size: [number, number, number]; palette: State[]; blocks: Block[]; root?: Tag; dataVersion?: number; entities:number;warnings:string[] }
export function parseBlueprint(bytes: Uint8Array, name: string): Blueprint {
  const { root } = readNBT(bytes); const tags = root.value as Record<string, Tag>; const size = plain(tags.size);
  if (!Array.isArray(size) || size.length !== 3 || size.some(n => !Number.isInteger(n) || n < 0 || n > 4096)) throw new Error('没有有效的结构尺寸；仅支持 Create / Java 结构 NBT。');
  if (tags.palettes) throw new Error('此蓝图包含多套方块表，第一版暂不支持。');
  const paletteData = plain(tags.palette);
  if (!Array.isArray(paletteData) || tags.blocks?.type !== 9) throw new Error('缺少 palette 或 blocks，不是支持的结构蓝图。');
  const palette: State[] = paletteData.map(s => { if (typeof s.Name !== 'string' || !s.Name.includes(':')) throw new Error('方块名称无效'); if (s.Properties && (typeof s.Properties !== 'object' || Object.values(s.Properties).some(v => typeof v !== 'string'))) throw new Error('方块属性无效'); return { name: s.Name, properties: s.Properties ?? {} }; });
  const entries = tags.blocks.value as Tag[];
  if (entries.length > 200_000) throw new Error('第一版最多打开 20 万个方块条目，请先使用较小蓝图。');
  const seen = new Set<string>();
  const blocks = entries.map(entry => {
    const b = entry.value as Record<string, Tag>, pos = plain(b.pos), state = plain(b.state);
    if (!Array.isArray(pos) || pos.length !== 3 || pos.some((n, i) => !Number.isInteger(n) || n < 0 || n >= size[i])) throw new Error('存在超出蓝图尺寸的方块坐标。');
    if (!Number.isInteger(state) || !palette[state]) throw new Error('方块表引用无效。');
    const key = pos.join(','); if (seen.has(key)) throw new Error('存在重复方块坐标。'); seen.add(key);
    return { pos: pos as Block['pos'], state, nbt: b.nbt };
  });
  const dataVersion = plain(tags.DataVersion);
  return { name, size: size as Blueprint['size'], palette, blocks, root, dataVersion, ...readBlueprintEntities(tags.entities) };
}
export interface Slice { axis: number; layer: number; mode: 'all' | 'below' | 'above' | 'single' }
export function visible(pos: number[], slice: Slice) { return slice.mode === 'all' || (slice.mode === 'single' ? pos[slice.axis] === slice.layer : slice.mode === 'above' ? pos[slice.axis] >= slice.layer : pos[slice.axis] <= slice.layer); }
export const isAir = (s: State) => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air', 'minecraft:structure_void'].includes(s.name);
export function demo(): Blueprint {
  const palette: State[] = [
    { name: 'minecraft:stone', properties: {} }, { name: 'minecraft:oak_leaves', properties: { persistent: 'true', distance: '1', waterlogged: 'true' } },
    { name: 'minecraft:redstone_block', properties: {} }, { name: 'minecraft:redstone_wire', properties: { north: 'none', south: 'none', east: 'side', west: 'side', power: '15' } },
    { name: 'minecraft:dispenser', properties: { facing: 'north', triggered: 'false' } }, { name: 'minecraft:dropper', properties: { facing: 'east', triggered: 'false' } },
    { name: 'minecraft:observer', properties: { facing: 'south', powered: 'false' } }, { name: 'create:basin', properties: { facing: 'down' } },
    { name: 'create:shaft', properties: { axis: 'x', waterlogged: 'false' } }, { name: 'create:cogwheel', properties: { axis: 'y', waterlogged: 'false' } },
    { name: 'create:mechanical_press', properties: { facing: 'north', axis_along_first_coordinate: 'false' } }, { name: 'unknown:example', properties: {} }
  ]; const blocks: Block[] = [];
  for (let x = 0; x < 9; x++) for (let z = 0; z < 5; z++) blocks.push({ pos: [x, 0, z], state: 0 });
  [2, 3, 3, 4, 5, 6].forEach((state, x) => blocks.push({ pos: [x + 1, 1, 1], state }));
  blocks.push({ pos: [1, 1, 3], state: 1 }, { pos: [3, 1, 3], state: 7 }, { pos: [3, 3, 3], state: 10 }, { pos: [5, 2, 3], state: 8 }, { pos: [6, 2, 3], state: 9 }, { pos: [7, 1, 3], state: 11 });
  return { name: '操作测试结构（程序生成，非真实蓝图）', size: [9, 5, 5], palette, blocks, entities: 0, warnings: ['这是操作测试结构，不能代替真实蓝图与游戏画面对照验收。'] };
}
