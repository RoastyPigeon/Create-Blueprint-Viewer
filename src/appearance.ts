import {preferences} from './session/storage.ts';
import {animateReadout, railDigits} from './readouts.ts';

/**
 * [块] 查看器外观
 * 负责: 主题偏好、文件名与剖切层号的表现。蓝图与剖切状态仍由查看器负责。
 * 接入: 页面创建后调用 `installAppearance`，用 showName 和 showLayer 传入实际值。
 * 别用于: 改变三维场景、网络颜色或数据。
 */
export const themes = {
  blueprint: '蓝图风格',
  andesite: '安山风格',
  copper: '铜绿风格',
  brass: '黄铜风格',
  rail: '列车风格',
  classic: '经典风格',
} as const;
type Theme = keyof typeof themes;
function hasTextMotion(theme: Theme): theme is Parameters<typeof animateReadout>[1] {
  return theme !== 'classic';
}
const key = 'blueprint-viewer.theme';

export function themeFor(value: string | null): Theme {
  return value && Object.hasOwn(themes, value) ? value as Theme : 'blueprint';
}

export function installAppearance() {
  // Preserve accessible labels and keyboard activation. Only the switch itself toggles.
  document.getElementById('app')!.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('input,button,a,select')) return;
    const control = target.closest('label')?.control;
    if (control instanceof HTMLInputElement && control.type === 'checkbox') event.preventDefault();
  }, true);
  const picker = document.querySelector<HTMLSelectElement>('#theme-picker')!;
  const title = document.getElementById('blueprint-title')!;
  const name = document.getElementById('blueprint-name')!;
  const layer = document.getElementById('layer-value')!;
  const tubes = document.querySelector<HTMLElement>('.layer-tubes')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let theme: Theme = 'blueprint';
  try { theme = themeFor(preferences.getItem(key)); } catch { /* Storage is optional. */ }

  const brand = document.querySelector<HTMLElement>('.brand h1')!;
  const edition = document.querySelector<HTMLElement>('.brand small')!;
  let stopEdition: (() => void) | undefined;
  let stopBrand: (() => void) | undefined;
  let stopName: (() => void) | undefined;
  const layerDisplay = numberDisplay(layer, tubes, 2);
  let firstLayer = false;
  function showName(value?: string, replay = false) {
    if (!replay && value !== undefined && !title.hidden && value === name.title) return;
    stopName?.();
    if (value === undefined) layerDisplay.stop();
    firstLayer = title.hidden && value !== undefined && theme === 'copper';
    title.hidden = value === undefined;
    const previous = name.title === value ? '' : name.title;
    name.textContent = name.title = value ?? '';
    if (value && !reduced.matches && hasTextMotion(theme)) {
      stopName = animateReadout(name, theme, false, previous);
    }
  }

  function showLayer(value: string, refresh = false) {
    // The hidden slider's initial zero is not a previously displayed layer.
    refresh ||= firstLayer;
    firstLayer = false;
    layerDisplay.show(value, theme, refresh, !reduced.matches, !!document.querySelector('#layer:active'));
  }

  function apply() {
    document.documentElement.dataset.theme = theme;
    picker.value = theme;
    stopBrand?.();
    stopEdition?.();
    if (!reduced.matches) {
      if (theme === 'andesite' && brand.getClientRects().length) stopBrand = animateReadout(brand, theme);
      if (edition.getClientRects().length && hasTextMotion(theme)) {
        stopEdition = animateReadout(edition, theme);
      }
    }
    showName(title.hidden ? undefined : name.title, true);
    showLayer(layer.textContent ?? '0', true);
  }
  for (const [id, label] of Object.entries(themes)) picker.add(new Option(label, id));
  picker.onchange = () => {
    theme = themeFor(picker.value);
    try { preferences.setItem(key, theme); } catch { /* Session only. */ }
    apply();
  };
  reduced.addEventListener('change', () => { layerDisplay.stop(); stopName?.(); stopBrand?.(); stopEdition?.(); });
  apply();
  return {showName, showLayer};
}

/** [块] 单个重要数值的主题读数。普通清单和节点数量保持静态。 */
export function numberDisplay(host: HTMLElement, tubes = host, minDigits = 1) {
  let cancel: ((() => void) & {retarget?: (value:string) => boolean}) | undefined;
  function stop() {
    cancel?.();
    cancel = undefined;
  }
  function show(value: string, theme: Theme, refresh: boolean, motion: boolean, dragging = false) {
    if (!refresh && host.textContent === value) return;
    if (!refresh && cancel?.retarget?.(value)) return;
    const previous = refresh ? '' : host.textContent ?? '';
    stop();
    host.textContent = value;
    if (theme === 'rail') {
      cancel = railDigits(host, previous, motion, dragging);
      return;
    }
    if (theme !== 'brass') {
      if (!motion || !host.getClientRects().length) return;
      if (theme !== 'classic') cancel = animateReadout(host, theme, true, previous, 0, dragging);
      return;
    }
    const digits = value.padStart(minDigits, '0');
    tubes.replaceChildren(...Array.from(digits, digit => {
      const tube = document.createElement('span');
      tube.textContent = digit;
      return tube;
    }));
    if (motion && tubes.getClientRects().length) {
      const old = previous ? previous.padStart(minDigits, '0').slice(-digits.length).padStart(digits.length) : '';
      let stagger = 0;
      const stops = Array.from(tubes.children, (tube, i) => {
        if (old[i] === digits[i]) return;
        return animateReadout(tube as HTMLElement, 'brass', true, old[i], stagger++, dragging);
      });
      cancel = () => stops.forEach(stop => stop?.());
    }
  }
  return {show, stop};
}
