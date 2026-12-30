import type { Block, Blueprint } from '../blueprint.ts';
import { setBlockLabel } from '../block-label.ts';
import { signalSourceCandidate } from '../redstone-graph.ts';
import { adjustableSource } from '../redstone-triggers.ts';
import type { NetworkAnalysis } from './network-analysis.ts';

/** The card and signal list always read the same output, including automatic and unknown levels. */
export function appendSignalControl(
  host: HTMLElement,
  bp: Blueprint,
  b: Block,
  name: string,
  analysis: NetworkAnalysis,
  redrawSignal: () => void,
  card = false
) {
  const state = bp.palette[b.state];
  if (!signalSourceCandidate(state) || !analysis.ensureRedstone(bp).sources.has(b)) return;
  const values = analysis.ensureSignalValues(bp);
  const label = document.createElement('label'),
    toggle = document.createElement('input');
  const value = values.outputs.get(b) ?? 0;
  const manual = analysis.signalOverrides.get(b),
    variable = adjustableSource(state);
  toggle.type = 'checkbox';
  toggle.checked = manual?.enabled ?? value > 0;
  toggle.onchange = () => {
    analysis.setSignal(b, {
      enabled: toggle.checked,
      strength: manual?.strength || value || 15,
    });
    redrawSignal();
  };
  const status = (values.unknown.has(b) ? '?' : value) + ' 级' + (manual && !card ? ' · 手动' : '');
  toggle.setAttribute('aria-label', name + ' ' + b.pos.join(', ') + ' 模拟触发');
  label.append(
    toggle,
    card
      ? Object.assign(document.createElement('span'), { textContent: '模拟触发 · ' + status })
      : setBlockLabel(document.createElement('span'), state, name, b.pos, ' · ' + status)
  );
  host.append(label);
  if (variable) {
    const control = document.createElement('label'),
      slider = document.createElement('input'),
      readout = document.createElement('output');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '15';
    slider.step = '1';
    slider.value = String(manual?.strength ?? value);
    slider.setAttribute('aria-label', name + ' ' + b.pos.join(', ') + ' 模拟输出强度');
    readout.textContent = slider.value;
    slider.oninput = () => {
      readout.textContent = slider.value;
    };
    slider.onchange = () => {
      const strength = Number(slider.value);
      analysis.setSignal(b, { enabled: strength > 0, strength });
      redrawSignal();
    };
    control.className = 'signal-setting';
    control.append(
      Object.assign(document.createElement('span'), { textContent: '设定强度' }),
      slider,
      readout
    );
    host.append(control);
  }
  if (manual) {
    const auto = document.createElement('button');
    auto.textContent = '恢复自动';
    auto.onclick = () => {
      analysis.setSignal(b);
      redrawSignal();
    };
    host.append(auto);
  }
}
