// Specification test of docs/system/engineering-environment.md, "What runs locally": the push hook
// runs exactly the listed steps, in their order.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { readTables, toCells, toCode } from './requirement-table.ts';

const hook = readFileSync('.githooks/pre-push', 'utf8');

test('the push hook runs exactly the listed steps, in their order', () => {
  const [steps = []] = readTables('What runs locally');
  const listed = steps.map((line) => {
    const [step, command = ''] = toCells(line, 2);
    return { step, command: toCode(command, true).join() };
  });
  const run = Array.from(
    hook.matchAll(/^step '([^']+)' ([^|&>\n]+?)(?: *(?:[|&>].*))?$/gmu),
    ([, step, command]) => ({ step, command }),
  );
  assert.ok(listed.length > 0);
  assert.deepEqual(run, listed);
});

test('every program that the hook starts to check something is a step', () => {
  const outside = hook
    .replace(/^\w+\(\) \{$[\s\S]*?^\}$/gmu, '')
    .split('\n')
    .filter((line) => /^\s*(?:pnpm|node|turbo|npx)\b/u.test(line));
  assert.deepEqual(outside, []);
});
