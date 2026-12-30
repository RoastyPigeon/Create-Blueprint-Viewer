import type { Resources } from '../resources.ts';

export interface Control {
  key: string;
  label: string;
  choices: { value: string; label: string }[];
  initial: string;
}

const compass = ['north', 'east', 'south', 'west'];
const labels: Record<string, string> = {
  north: '北',
  east: '东',
  south: '南',
  west: '西',
  up: '上',
  down: '下',
  x: '沿 X 轴',
  y: '沿 Y 轴',
  z: '沿 Z 轴',
  floor: '落地',
  wall: '贴墙',
  ceiling: '倒挂',
  bottom: '下半',
  top: '上半',
  double: '双层',
  left: '左',
  right: '右',
  single: '单个',
  lower: '下部',
  upper: '上部',
  straight: '直形',
  inner_left: '左内角',
  inner_right: '右内角',
  outer_left: '左外角',
  outer_right: '右外角',
  normal: '普通',
  true: '是',
  false: '否',
};
const titles: Record<string, string> = {
  face: '安装面',
  attachment: '安装方式',
  attached: '吊链合并',
  half: '半部',
  type: '类型',
  variant: '变体',
  style: '样式',
  shape: '形状',
  axis: '模型轴向',
  horizontal_axis: '模型轴向',
  facing: '朝向',
  horizontal_facing: '朝向',
  rotation: '朝向',
};
// Infer only placement and appearance fields, never offer simulated power, fluid or inventory settings.
export function stateOptions(definition: any, defaults: Record<string, string>, straightPipe = false) {
  const fields = new Map<string, Set<string>>();
  const variants = Object.entries(definition?.variants ?? {});
  // Also admit custom, named model variants (e.g. an addon's finish=oak|iron).
  // Numeric counters, flags and runtime state are not placement choices.
  const models = new Map<string, Set<string>>();
  for (const [rule, use] of variants) {
    for (const pair of rule.split(',')) {
      const [key, value] = pair.split('=');
      if (
        !/^[a-z][a-z0-9_]*$/.test(key) ||
        !value ||
        !/^[a-z][a-z0-9_]*$/.test(value) ||
        /^(true|false)$/.test(value) ||
        /^(model|power|fluid|waterlogged|status|state|mode|animation|part)$/.test(key)
      )
        continue;
      const set = models.get(key) ?? new Set<string>();
      const ref = Array.isArray(use) ? use[0] : use;
      if (typeof ref?.model === 'string') set.add(ref.model);
      models.set(key, set);
    }
  }
  function add(k: string, v: unknown) {
    if (typeof v !== 'string' || (!Object.hasOwn(titles, k) && (models.get(k)?.size ?? 0) < 2)) return;
    const values = fields.get(k) ?? new Set<string>();
    for (const s of v.split('|')) if (/^[a-z0-9_-]+$/.test(s)) values.add(s);
    fields.set(k, values);
  }
  function when(node: unknown) {
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'AND' || k === 'OR') && Array.isArray(v)) v.forEach(when);
      else add(k, v);
    }
  }
  for (const rule of Object.keys(definition?.variants ?? {}))
    for (const pair of rule.split(',')) {
      const [k, v] = pair.split('=');
      add(k, v);
    }
  if (Array.isArray(definition?.multipart)) for (const part of definition.multipart) when(part?.when);
  // Entity renderers (notably signs) frequently have an empty blockstate model.
  if (straightPipe || (defaults.axis && !fields.has('axis'))) fields.set('axis', new Set(['x', 'y', 'z']));
  if (defaults.facing && !fields.has('facing')) fields.set('facing', new Set(compass));
  if (defaults.rotation !== undefined && defaults.attached !== undefined)
    fields.set('attached', new Set(['true', 'false']));
  if (defaults.rotation !== undefined && !fields.has('rotation'))
    fields.set('rotation', new Set(Array.from({ length: 16 }, (_, i) => String(i))));
  const controls: Control[] = [];
  for (const [key, set] of fields) {
    if (defaults[key] !== undefined) set.add(defaults[key]);
    if (set.size < 2 || set.size > 64) continue;
    const values = Array.from(set);
    if (key === 'rotation') values.sort((a, b) => +a - +b);
    const choices = values.map((value) => ({
      value,
      label:
        key === 'rotation' && values.length === 16
          ? (Number(value) % 4 === 0 ? labels[compass[(Number(value) / 4 + 2) % 4]] + ' · ' : '') +
            Number(value) * 22.5 +
            '°'
          : Object.hasOwn(labels, value)
            ? labels[value]
            : value,
    }));
    controls.push({
      key,
      label: Object.hasOwn(titles, key) ? titles[key] : key,
      choices,
      initial: defaults[key] ?? (straightPipe && key === 'axis' ? 'y' : values[0]),
    });
  }
  return controls;
}
export function placementControls(res: Resources, id: string, pipe: boolean) {
  let def;
  try {
    def = res.json('assets/' + id.replace(':', '/blockstates/') + '.json');
  } catch {
    /* Missing or malformed models still use known defaults. */
  }
  return stateOptions(def, res.displayState({ name: id, properties: {} }).properties, pipe);
}

export function turn(controls: Control[], props: Record<string, string>, back: boolean, spatial = false) {
  for (const key of ['rotation', 'facing', 'horizontal_facing', 'axis', 'horizontal_axis']) {
    const field = controls.find((f) => f.key === key);
    if (!field) continue;
    const values = field.choices.map((c) => c.value);
    const order =
      key === 'rotation'
        ? values
        : (key.endsWith('axis')
            ? spatial
              ? ['x', 'z', 'y']
              : ['x', 'z']
            : spatial
              ? [...compass, 'up', 'down']
              : compass
          ).filter((v) => values.includes(v));
    const i = order.indexOf(props[key]);
    if (i < 0 || order.length < 2) continue;
    return { ...props, [key]: order[(i + (back ? -1 : 1) + order.length) % order.length] };
  }
}
