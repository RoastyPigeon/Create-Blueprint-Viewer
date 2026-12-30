import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inventory, literals } from '../scripts/theme-colors.mjs';
test('UI colors come from themes; existing rendering colors cannot silently spread', () => {
  const baseline = JSON.parse(readFileSync(new URL('./theme-color-baseline.json', import.meta.url), 'utf8'));
  const problems = [];
  for (const [file, colors] of Object.entries(inventory())) {
    for (const [color, count] of Object.entries(colors)) {
      if (Number(count) > (baseline[file]?.[color] ?? 0)) problems.push(file + ' · ' + color);
    }
  }
  assert.deepEqual(
    problems,
    [],
    '新增界面颜色请使用主题变量。固定语义色需单独审核。\n' + problems.join('\n')
  );
});
test('flags literal CSS and script styles and accepts theme variables', () => {
  assert.deepEqual(literals('styles/new.css', '.test {color:#ABC;background:rgba(0,0,0,.7)}'), [
    '#abc',
    'rgba(0,0,0,.7)',
  ]);
  assert.deepEqual(literals('ui/new.ts', "node.style.color = '#abdef0'"), ['#abdef0']);
  assert.deepEqual(literals('styles/new.css', '.test {color:var(--accent)}'), []);
});
