import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// Theme palettes and the fixed 3D/rendering palettes are separate from ordinary component styles.
const themes = new Set([
  'styles/classic.css',
  'styles/blueprint.css',
  'styles/brass.css',
  'styles/casings.css',
  'styles/appearance.css',
]);
export function literals(file, source) {
  if (themes.has(file)) return [];
  const css = file.endsWith('.css');
  const content = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const result = [];
  for (const line of content.split('\n')) {
    if (
      !css &&
      !/(?:style\b|cssText|border(?:Color)?|[Cc]olor|background|[Ss]hadow|[Ff]ill|[Ss]troke|setProperty)/.test(
        line
      )
    )
      continue;
    for (const match of line.matchAll(
      /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})\b|(?:rgb|hsl)a?\([^)]*\)/gi
    )) {
      // Do not count #abc selectors.
      if (css && /^\s*[{,]/.test(line.slice(match.index + match[0].length))) continue;
      result.push(match[0].toLowerCase().replace(/\s+/g, ' '));
    }
  }
  return result;
}
export function inventory() {
  const counts = {};
  for (const name of readdirSync('src', { recursive: true }).sort()) {
    if (!/\.(?:ts|css)$/.test(name)) continue;
    const file = name.replaceAll('\\', '/');
    const colors = literals(file, readFileSync(join('src', name), 'utf8'));
    if (colors.length)
      counts[file] = colors.reduce((acc, c) => {
        acc[c] = (acc[c] ?? 0) + 1;
        return acc;
      }, {});
  }
  return counts;
}
