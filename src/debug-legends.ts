import {SPEED_BANDS} from './kinetic-speeds.ts';
import {rateColors, phaseColors, phaseNames} from './kinetic-efficiency-view.ts';

/**
 * [块] 彩虹调试图例
 * 负责: 从三维标记使用的分档和颜色创建图例，每次返回独立节点。
 * 接入: 用 `speedLegend` 或 `efficiencyLegend` 创建，调用面板决定何时显示。
 */
export function speedLegend() {
  const bands = document.createElement('div');
  bands.className = 'kinetic-sim-bands';
  for (const band of SPEED_BANDS) {
    const chip = document.createElement('i');
    chip.style.background = '#' + band.color.toString(16).padStart(6, '0');
    const label = document.createElement('span');
    label.append(chip, band.label);
    bands.append(label);
  }
  return bands;
}

export function efficiencyLegend(kind:'text'|'graphic'='graphic') {
  const legend = document.createElement('p');
  legend.className = 'efficiency-legend';
  const chip = (color: string) => `<span style="color:${color}">■</span>`;
  const labels = chip(rateColors.machine)+' 加工机器 '+chip(rateColors.logistics)+' 物流元件';
  if(kind==='text')legend.innerHTML=labels;else {
    const phases = Object.keys(phaseColors) as (keyof typeof phaseColors)[];
    legend.innerHTML = labels+'<br>圆环一圈＝一轮：'
      + phases.map(k => chip(phaseColors[k]) + phaseNames[k]).join(' ')
      + ' · ×N 为合并台数'
      + '<br>细条填满＝满速（256 RPM）；三锭图标＝堆，纸箱图标＝包裹；风机细条显示风程与介质，最高 ×N 表示一堆物品最多同时接触 N 股同类气流。点风机可切换加工位置、查看耗时'
      + '<br>t＝游戏刻，1 秒 20t';
  }
  return legend;
}
