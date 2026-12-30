import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

test('static source imports stay acyclic (dynamic boundaries and explicit types excluded)', () => {
  const done = new Set<string>(),
    stack: string[] = [],
    cycles = new Set<string>();
  function visit(file: string) {
    if (stack.includes(file)) {
      cycles.add([...stack.slice(stack.indexOf(file)), file].map((x) => path.basename(x)).join(' -> '));
      return;
    }
    if (done.has(file)) return;
    done.add(file);
    stack.push(file);
    const { statements } = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    for (const item of statements) {
      if (!ts.isImportDeclaration(item) && !ts.isExportDeclaration(item)) continue;
      const target = item.moduleSpecifier?.text;
      if (
        !target?.startsWith('.') ||
        !target.endsWith('.ts') ||
        (ts.isExportDeclaration(item) ? item.isTypeOnly : item.importClause?.isTypeOnly)
      )
        continue;
      const clause = ts.isImportDeclaration(item) ? item.importClause : undefined;
      const binding = ts.isExportDeclaration(item) ? item.exportClause : clause?.namedBindings;
      if (
        !clause?.name &&
        binding &&
        'elements' in binding &&
        binding.elements.length &&
        binding.elements.every((x) => x.isTypeOnly)
      )
        continue;
      visit(path.join(path.dirname(file), target));
    }
    stack.pop();
  }
  for (const file of fs.readdirSync('src', { recursive: true }))
    if (file.endsWith('.ts')) visit(path.join('src', file));

  assert.ok(done.size);
  assert.deepEqual([...cycles], []);
});
