import { keyLabel as key } from './shortcuts.ts';
import type { BlockOption } from './block-catalog.ts';
import type { Resources } from '../resources.ts';
import { modelOptions, isTankModel, isPreviewPipe, previewState, type Appearance } from './preview-models.ts';
import { placementControls, turn, type Control } from './state-options.ts';
import { el } from '../ui/elements.ts';

interface Draft {
  item?: BlockOption;
  appearance?: Appearance;
  profile?: unknown;
}

export function modelPicker(host: HTMLElement, refresh: () => void) {
  let fields: Control[] = [];
  let signature = '';
  let source: Resources | undefined;
  let selected: BlockOption | undefined;
  let active: Draft | undefined;
  const hint = el('small');
  function render(s: Draft, res: Resources, editable: boolean) {
    active = editable ? s : undefined;
    const id = s.item?.blockId;
    const family =
      id &&
      modelOptions(
        id,
        (k) => res.files.has('assets/' + k.replace(':', '/blockstates/') + '.json'),
        s.item?.forms,
        res.names
      );
    host.hidden = true;
    if (!id || !family || (s.profile && !isTankModel(id))) return;
    const model = s.appearance?.model ?? family.initial;
    const next = id + '|' + model;
    const changed = next !== signature || source !== res || selected !== s.item;
    if (changed) {
      source = res;
      selected = s.item;
      signature = next;
      fields = isTankModel(id)
        ? []
        : placementControls(res, model, isPreviewPipe({ name: model, properties: {} }));
    }
    const all: Control[] =
      family.options.length > 1
        ? [{ key: 'model', label: '预览模型', initial: family.initial, choices: family.options }, ...fields]
        : fields;
    if (!all.length) return;
    const properties: Record<string, string> = {};
    for (const f of fields) {
      const prior = s.appearance?.properties[f.key];
      properties[f.key] = prior && f.choices.some((o) => o.value === prior) ? prior : f.initial;
    }
    s.appearance = { model, properties };
    host.hidden = false;
    if (changed) {
      host.replaceChildren();
      for (const f of all) {
        const label = el('label', 'edit-form edit-models');
        const input = el('select');
        input.setAttribute('aria-label', f.label);
        input.dataset.prop = f.key;
        input.append(...f.choices.map((o) => new Option(o.label, o.value)));
        input.onchange = () => {
          if (!active?.appearance) return;
          if (f.key === 'model') active.appearance.model = input.value;
          else active.appearance.properties[f.key] = input.value;
          input.blur();
          refresh();
        };
        label.append(el('span', '', f.key === 'model' ? '外观' : f.label), input);
        host.append(label);
      }
      host.append(hint);
    }
    for (const input of host.querySelectorAll('select')) {
      const k = input.dataset.prop!;
      input.disabled = !editable;
      input.value = k === 'model' ? model : properties[k];
    }
    hint.textContent = key('turn') + ' 顺时针 · ' + key('reverse') + ' 逆时针';
    hint.hidden = !editable || !turn(fields, properties, false);
    return previewState(id, s.appearance);
  }
  return {
    render,
    rotate(back: boolean, repeat: boolean) {
      if (!active?.appearance) return false;
      const next = turn(fields, active.appearance.properties, back);
      if (!next) return false;
      if (!repeat) {
        active.appearance.properties = next;
        refresh();
      }
      return true;
    },
  };
}
