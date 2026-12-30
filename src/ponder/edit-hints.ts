import type { Callout } from './callouts.ts';
import type { Topic } from './catalog.ts';
import { visibleControl } from './spotlight.ts';
import { searchReady } from './search.ts';

type Box = { min: readonly number[]; size: readonly number[] };
export type HintWork = {
  readonly frameShift?: readonly [number, number, number];
  readonly held?: string;
  readonly index: number;
  readonly copiedRegion?: Box;
  readonly activeRegion?: Box;
};
export type HintTarget = {
  control?: string;
  words?: string;
  labels?: Callout[];
  port?: boolean;
  message?: string;
};

const sameBox = (box: Box | undefined, min: number[], size: number[]) =>
  box && min.every((v, i) => v === box.min[i] && size[i] === box.size[i]);

// A floor-only selection works just as well as framing the entire example.
export function includesBatchFloor(box?: Box) {
  return !!box && [4, 1, 3].every((length, i) => box.min[i] <= 0 && box.min[i] + box.size[i] >= length);
}
const backToSelection = (message: string): HintTarget => ({ control: 'dialog[open] .edit-back', message });

function fields(entries: [string, string][], submit: HintTarget = { control: 'dialog[open] .primary' }) {
  for (const [label, value] of entries) {
    const control = '[aria-label="' + label + '"]';
    const field = visibleControl(control) as HTMLInputElement | undefined;
    if (field && field.value !== value) return { control };
  }
  return submit;
}
function material(key: string) {
  if (visibleControl('.edit-card')) return { control: '.edit-open' };
  if (!visibleControl('#block-palette'))
    return { control: visibleControl('#library-recipes') ? '#library-recipes' : '[data-tab=blocks]' };
  const search = '#block-palette input[type=search]',
    item = '[data-block-key="' + key + '"]';
  return { control: searchReady(search, item) ? item : search };
}

// In a challenge, the player may skip steps, close a dialog or use shortcuts.
// Inspect the actual selection and clipboard instead of replaying a script.
export function editHint(id: Topic, first: boolean, work?: HintWork, missing = -1): HintTarget {
  const on = (sel: string) => !!visibleControl(sel + '[aria-pressed=true]');
  const undo = { control: '#edit-undo' };
  if (id === 'repair') {
    if (missing === 1) return on('#edit-toggle') ? undo : { control: '#edit-toggle' };
    if (!first) return { control: on('#kinetic-toggle') ? '[data-mode=power]' : '#kinetic-toggle' };
    if (on('#kinetic-toggle')) return { control: '#kinetic-toggle' };
  }
  if (!on('#edit-toggle')) return { control: '#edit-toggle' };
  if (id === 'project' || id === 'edit')
    return work?.index === 0 && id === 'edit' ? { control: '#edit-redo' } : undo;
  if (id === 'walk') {
    if (on('#walk-mode')) return {};
    if (!work?.held) return material('create:andesite_casing');
    return { control: '#walk-mode', labels: [['落脚点', [6, 0, 6], [0, 0.5, 0]]] };
  }
  if (id === 'repair')
    return work?.held === 'create:creative_motor' ? { port: true } : material('create:creative_motor');
  const box = work?.activeRegion;
  const dialog = visibleControl('dialog[open].edit-dialog');
  const slice = id === 'copy';
  const min = slice ? [0, 0, 0] : [0, 2, 0],
    size = slice ? [1, 2, 3] : [1, 1, 2];
  if (dialog) {
    if (work?.index || (id === 'copy' && !first)) return backToSelection('先关闭弹窗，再撤销上一次修改。');
    if (id === 'batch' && dialog.querySelector('[aria-label=批量操作]')) {
      if (!includesBatchFloor(box))
        return backToSelection('选区还没框住整层石头。先返回选区，点「框选整机」，再打开「批量修改…」。');
      if (dialog.dataset.material !== 'create:andesite_casing')
        return backToSelection('先返回选区，把放置的材料改为安山机壳。');
      const mode = dialog.querySelector<HTMLSelectElement>('[aria-label=批量操作]')!;
      if (mode.value !== 'replace')
        return { control: '[aria-label=批量操作]', message: '地板已经框好了，选「指定替换」，只更换石头。' };
      const match = dialog.querySelector<HTMLSelectElement>('[aria-label=被替换方块]');
      if (!match || match.disabled || !Array.from(match.options).some((o) => o.value === 'minecraft:stone'))
        return backToSelection('列表里没有石头。返回后框住地板，再打开「批量修改…」。');
      if (match.value !== 'minecraft:stone')
        return {
          control: '[aria-label=被替换方块]',
          message: '在被替换的方块中选「石头 × 12」，保留上面的传动杆和机壳。',
        };
      return {
        control: 'dialog[open] .primary',
        message: '核对「石头 × 12」和「替换为 安山机壳」。看到「实际修改 12 格」时，点「确认修改」。',
      };
    }
    if (slice && dialog.querySelector('[aria-label=切片方向]'))
      return fields([
        ['切片方向', '0'],
        ['起始坐标', '0'],
        ['厚度', '1'],
      ]);
    if ((slice || id === 'spacing') && dialog.querySelector('[aria-label=粘贴位置]')) {
      if (!sameBox(work?.copiedRegion, min, size))
        return backToSelection('剪贴板里的范围不对。先取消粘贴，重新框选并复制。');
      return fields([
        ['粘贴位置', slice ? '8' : '1'],
        ['旋转', '0'],
        ['镜像', '0'],
        ['堆叠方向', slice ? '1' : '0'],
        ['堆叠次数', '3'],
        ['堆叠间隔', '0'],
      ]);
    }
    return backToSelection('这一步需要换个工具，先关闭当前弹窗。');
  }
  if (work?.index || (slice && !first)) return undo;
  if (id === 'batch' && work?.held !== 'create:andesite_casing') return material('create:andesite_casing');
  if (!visibleControl('.edit-card')) return { control: '.edit-open' };
  const all = { control: '.edit-copy button', words: '框选整机' };
  if (id === 'batch')
    return includesBatchFloor(box)
      ? { control: '.edit-apply', message: '地板都在框里了。点「批量修改…」，选「指定替换」，再选石头。' }
      : all;
  if (!sameBox(box, min, size)) {
    if (slice) return { control: '.edit-copy button', words: '框选单片…' };
    if (!box || box.min[0] || box.min[2] || box.size[2] !== 2) return all;
    return fields(
      [
        ['起点Y', '2'],
        ['尺寸Y', '1'],
        ['尺寸X', '1'],
      ],
      all
    );
  }
  return {
    control: '.edit-actions button',
    words: sameBox(work?.copiedRegion, min, size) ? '粘贴…' : '复制',
  };
}
