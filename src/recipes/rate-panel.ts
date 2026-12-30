import { machineNeeds, machineCounts } from '../recipe-rates.ts';
import { formatAmount, type TreeNode } from '../recipe-tree.ts';
import type { RecipeTreeDeps } from '../recipe-tree-view.ts';
import { readMap, writeMap } from './preferences.ts';
import { el } from '../ui/elements.ts';

/** Rate and recipe multiplier are independent. Use one unrounded tree, even in whole-batch view. */
export function ratePanel(
  deps: Pick<
    RecipeTreeDeps,
    'name' | 'typeLabel' | 'gameVersion' | 'blueprintOpen' | 'blueprintMachines' | 'iconFor'
  >,
  storageKey: string
) {
  // ---------- machine counts: how many of each machine for a rate of the final product ----------
  const rateSet = (() => {
    const v = readMap<number>(storageKey);
    return { perMin: v.perMin > 0 ? v.perMin : 60, rpm: v.rpm > 0 && v.rpm <= 256 ? v.rpm : 256 };
  })();
  const rates = el('div', 'rt-rates'),
    rateList = el('div', 'rt-rate-list');
  const numBox = (label: string, value: number, max: number, hint: string, set: (n: number) => void) => {
    const box = el('label', 'rt-rate-in'),
      input = el('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = String(value);
    input.setAttribute('aria-label', label);
    box.title = hint;
    input.oninput = () => {
      const v = Number(input.value);
      if (v > 0 && v <= max) {
        set(v);
        writeMap(storageKey, rateSet);
        drawRates();
      }
    };
    input.onblur = () => {
      input.value = String(label === '转速' ? rateSet.rpm : rateSet.perMin);
    };
    box.append(input);
    return box;
  };
  {
    const head = el('h4', '', '机器数量');
    head.title =
      '照这个速度出最终产物，每种机器要几台。节拍和效率模式相同（进游戏计过时）；供料、运输、应力都没算';
    const line = el('div', 'rt-rate-set');
    line.append(
      el('span', '', '每分钟'),
      numBox('每分钟产量', rateSet.perMin, 1e6, '每分钟要多少个最终产物', (v) => {
        rateSet.perMin = v;
      }),
      el('span', '', '个 ·'),
      numBox('转速', rateSet.rpm, 256, '所有机器都按这个转速算（1–256 RPM）', (v) => {
        rateSet.rpm = v;
      }),
      el('span', '', 'RPM')
    );
    rates.append(
      head,
      line,
      el('small', 'rt-sum-note', '按这里的转速估算，独立于彩虹调试。只比较工位数量，不计供料和应力。'),
      rateList
    );
  }
  const perMinute = (n: number) => formatAmount(n * 60);
  let ratesTree: TreeNode | undefined;
  function drawRates() {
    rateList.replaceChildren();
    const exactTree = ratesTree;
    if (!exactTree) return;
    const plan = machineNeeds(exactTree, rateSet.perMin, rateSet.rpm, deps.gameVersion?.());
    const open = deps.blueprintOpen?.() ?? false;
    for (const need of plan.needs) {
      const row = el('div', 'rt-sum-row rt-rate-row');
      const match = open ? deps.blueprintMachines([need.machine], need.steps[0].type)[0] : undefined;
      const { whole, have, short, load } = machineCounts(need.count, match?.count);
      const pair = need.machine === 'create:crushing_wheel_controller';
      const unit = pair
        ? ' 对'
        : ['create:compacting', 'create:mixing'].includes(need.steps[0].type)
          ? ' 组'
          : ' 台';
      row.append(
        deps.iconFor(
          need.machine === 'create:crushing_wheel_controller' ? 'create:crushing_wheel' : need.machine
        ),
        el(
          'span',
          'rt-rate-name',
          need.steps[0].type === 'create:compacting'
            ? '压机＋工作盆'
            : need.steps[0].type === 'create:mixing'
              ? '搅拌器＋工作盆'
              : need.machine === 'create:crushing_wheel_controller'
                ? '成对粉碎轮'
                : deps.name(need.machine)
        ),
        el('b', 'rt-amt', `至少 ${whole}${unit}`)
      );
      if (open) {
        row.dataset.machine = need.machine;
        row.dataset.required = String(whole);
        row.dataset.missing = String(short);
        row.append(
          el(
            'small',
            'rt-rate-have' + (short > 0 ? ' short' : ''),
            `蓝图已有 ${have}${unit}` + (short > 0 ? ` · 还缺 ${short}${unit}` : ' · 数量足够')
          )
        );
        if (match && need.machine === 'create:crushing_wheel_controller')
          row.append(el('small', 'rt-rate-have', match.description));
      }
      row.title =
        (pair ? '成对粉碎轮' : deps.name(need.machine)) +
        `至少需要 ${whole}${unit}，理论负载为 ${load}${unit}，每分钟共加工 ${perMinute(need.runs)} 次\n` +
        need.steps
          .map(
            (s) =>
              `· ${deps.name(s.key)}（${deps.typeLabel(s.type)}）：每分钟 ${perMinute(s.runs)} 次，每组每分钟 ${perMinute(s.perMachine)} 次 · ${s.detail}`
          )
          .join('\n');
      rateList.append(row);
    }
    if (plan.skipped.length) {
      const by = new Map<string, string[]>();
      for (const s of plan.skipped) by.set(s.reason, [...(by.get(s.reason) ?? []), deps.name(s.key)]);
      for (const [reason, names] of by) {
        const row = el('div', 'rt-sum-row rt-rate-skip');
        row.append(el('small', '', '未算 · ' + reason));
        row.title = reason + '\n' + names.join('、');
        rateList.append(row);
      }
    }
    if (!plan.needs.length && !plan.skipped.length)
      rateList.append(el('small', 'rt-sum-note', '没有要算的加工'));
  }

  return (tree: TreeNode) => {
    ratesTree = tree;
    drawRates();
    return rates;
  };
}
