import type { Block } from '../blueprint.ts';
import { FAN_PROCESS_LABEL } from '../fan-airflow.ts';
import { linkButton, posText } from '../list-parts.ts';
import { amountText, type TimeUnit } from '../kinetic-efficiency-view.ts';
import { fanTiers, type FanSite } from './fan-processing.ts';

export function showProcessingTiers(host: HTMLElement, tiers: ReturnType<typeof fanTiers>) {
  const table = document.createElement('div');
  table.className = 'efficiency-tiers';
  for (const t of tiers) {
    const row = document.createElement('span');
    row.textContent = t.items + ' 件 · ' + t.ticks + 't（' + Number((t.ticks / 20).toFixed(2)) + ' 秒）';
    table.append(row);
  }
  host.append(table);
}

export function showFanSites(
  host: HTMLElement,
  sites: FanSite[],
  unit: TimeUnit,
  locate?: (b: Block) => void
) {
  if (!sites.length) return;
  const picker = document.createElement('select'),
    result = document.createElement('div');
  picker.className = 'fan-site-picker';
  picker.setAttribute('aria-label', '气流加工位置');
  for (const site of sites) {
    const option = document.createElement('option');
    option.textContent =
      FAN_PROCESS_LABEL[site.medium] +
      ' · ' +
      site.pos.join('/') +
      ' · ' +
      (site.mixed ? '混合' : site.fans.length + ' 股');
    picker.append(option);
  }
  const render = () => {
    const site = sites[picker.selectedIndex];
    result.replaceChildren();
    const line = (text: string, cls = 'efficiency-note') =>
      result.append(Object.assign(document.createElement('p'), { className: cls, textContent: text }));
    if (site.mixed) line('多种加工气流交叉，可能重置进度，暂不合计。');
    else {
      const tiers = fanTiers(site.fans.length, site.kind);
      line(
        (site.kind === 'handler' ? '带面或置物台' : '掉落物') +
          (site.straddles ? '（跨两层）' : '') +
          ' · 每刻推进 ' +
          site.fans.length +
          ' 次',
        'efficiency-rate'
      );
      showProcessingTiers(result, tiers);
      line(
        '每次 64 件时，单个位置约 ' +
          amountText((64 * 20) / tiers[3].ticks, '件', unit) +
          '。需持续覆盖，不能按风机台数再相加。'
      );
      if (site.kind === 'handler') line('移动中的物品需在有效风段内停留足够长时间。');
      else line('按格子中心估算，掉落物需停留在该处，不模拟吹移。');
    }
    if (locate && site.fans.length > 1) {
      const list = document.createElement('details'),
        summary = document.createElement('summary');
      summary.textContent = '参与这处加工的同类风机 · ' + site.fans.length + ' 台';
      list.append(summary);
      for (const fan of site.fans) list.append(linkButton(posText(fan), () => locate(fan)));
      result.append(list);
    }
  };
  picker.onchange = render;
  host.append(picker, result);
  render();
}
