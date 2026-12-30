import type { Hint } from './guide-steps.ts';
import { elementBox, visibleControl } from './spotlight.ts';

// Let players use the entire form while pointing only at the control to act on.
// A search can replace its results or a signal can rebuild its row mid-step.
export function guideScope([target]: Hint) {
  return typeof target === 'string' ? target : target.scope;
}

export function searchFocus(result: string, tree = false) {
  return (scope: HTMLElement) => {
    const query = 'input[type=search]';
    const field = visibleControl(query, scope) as HTMLInputElement | undefined;
    if (!field) {
      if (tree && visibleControl('.rb-self,.rb-tree-card', scope)) return '.rb-self,.rb-tree-card';
      return '[title="返回物品列表"]';
    }
    return field.value.trim() && visibleControl(result, scope) ? result : query;
  };
}
export function signalFocus(reset: boolean) {
  return (scope: HTMLElement) => {
    if (reset && visibleControl('.signal-source-list button', scope)) return '.signal-source-list button';
    const toggle = '.signal-source-list input[type=checkbox]';
    return visibleControl(toggle, scope) ? toggle : 'summary';
  };
}

export function guideFocus() {
  let revealed: HTMLElement | undefined;
  return ([target]: Hint, scope: HTMLElement | undefined, entering: boolean) => {
    const group = typeof target === 'string' ? undefined : target;
    const focus = group?.focus;
    const control =
      scope && focus ? visibleControl(typeof focus === 'string' ? focus : focus(scope), scope) : scope;
    const scroll = group?.scrollTip;
    const reveal = scroll ? scope : control;
    if (reveal && (entering || revealed !== reveal)) {
      reveal.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      revealed = reveal;
    }
    return control && elementBox(control, 4);
  };
}
