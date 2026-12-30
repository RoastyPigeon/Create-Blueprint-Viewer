import test from 'node:test';
import pkg from '../package.json' with {type:'json'};
import assert from 'node:assert/strict';
import {viewerShell} from '../src/viewer-shell.ts';
import {speedLegend, efficiencyLegend} from '../src/debug-legends.ts';
import {SPEED_BANDS} from '../src/kinetic-speeds.ts';
import {phaseColors, phaseNames, rateColors} from '../src/kinetic-efficiency-view.ts';

/** [测] 查看器静态界面
 * 查: 接口约定 | 纯逻辑 | 持久 */
test('shell IDs are unique and labelled controls resolve before event binding', () => {
  assert.doesNotMatch(viewerShell, /<\/button>\s+<button\b/);
  const ids = [...viewerShell.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.match(viewerShell, /<header>[^]*?id="blueprint-title"[^]*?id="close"[^]*?<\/header>/);
  assert.ok(viewerShell.includes(`蓝图工作台 · ${pkg.version}</small>`));
  assert.doesNotMatch(viewerShell, /只读工作台|查看版 /);
  const targets = new Set(ids);
  assert.equal(ids.length, targets.size);
  for (const id of ['viewport', 'settings', 'focus-distance', 'kinetic-toggle', 'recent-list', 'selection-content', 'resize-selection']) {
    assert.ok(targets.has(id), id);
  }
  for (const ref of viewerShell.matchAll(/\s(?:for|aria-controls|aria-labelledby)="([^"]+)"/g)) {
    for (const id of ref[1].split(' ')) assert.ok(targets.has(id), id);
  }
});

/** [测] 彩虹调试图例
 * 查: 画面表现 | 纯逻辑 | 持久 */
test('each panel gets its own speed bands and the correct efficiency key', t => {
  class Element {
    children: Element[] = [];
    textContent = '';
    style = {background: ''};
    append(...items: (Element | string)[]) {
      for (const item of items) {
        if (typeof item === 'string') this.textContent += item;
        else this.children.push(item);
      }
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {configurable:true, value:{createElement: () => new Element()}});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const bands = speedLegend();
  assert.notEqual(bands, speedLegend());
  assert.equal(bands.className, 'kinetic-sim-bands');
  assert.equal(bands.children.length, SPEED_BANDS.length);
  SPEED_BANDS.forEach((band, i) => {
    const label = bands.children[i];
    const swatch = label.children[0];
    assert.equal((swatch as HTMLElement).style.background, '#' + band.color.toString(16).padStart(6, '0'));
    assert.equal(label.textContent, band.label);
  });
  const text = efficiencyLegend('text').innerHTML;
  assert.equal(text, `<span style="color:${rateColors.machine}">■</span> 加工机器 <span style="color:${rateColors.logistics}">■</span> 物流元件`);
  const graphic = efficiencyLegend('graphic').innerHTML;
  for (const phase of Object.keys(phaseNames) as (keyof typeof phaseNames)[]) {
    assert.ok(graphic.includes(`<span style="color:${phaseColors[phase]}">■</span>${phaseNames[phase]}`));
  }
  assert.match(graphic, /×N 为合并台数.*1 秒 20t/);
});
