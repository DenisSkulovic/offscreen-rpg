// Specification test of docs/system/engineering-environment.md, "What runs locally": the push hook
// runs exactly the listed steps, in their order, and stops when one fails.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { readTables, toCells, toCode } from './requirement-table.ts';

/** The hook without its comments. */
const hook = readFileSync('.githooks/pre-push', 'utf8').replace(
  /^ *#.*\n/gmu,
  '',
);
/** What it does after its functions. */
const [, body = ''] = hook.split(/^turbo\(\) \{$[\s\S]*?^\}$/mu);

test('the push hook runs exactly the listed steps, in their order', () => {
  const [steps = []] = readTables('What runs locally');
  const listed = steps.map((line) => {
    const [step = '', command = ''] = toCells(line, 2);
    return `${step}: ${toCode(command, true).join()}`;
  });
  const run = Array.from(
    body.matchAll(/^step '([^']+)' (.+)$/gmu),
    ([, step = '', command = '']) => `${step}: ${command}`,
  );
  assert.ok(listed.length > 0);
  assert.deepEqual(run, listed);
});

test('a step that fails stops the push', () => {
  assert.match(hook, /^set -eu$/mu);
  // A plain call: behind `||`, `&&` or `if`, a function goes on after a command that fails.
  assert.match(
    hook,
    /^step\(\) \{\n(?: {2}\w.*\n)*? {2}"\$@"\n(?: {2}.*\n)*?\}$/mu,
  );
  const rest = body
    .replace(
      /^if \[ -n "\$\(git status --porcelain\)" \]; then$[\s\S]*?^fi$/mu,
      '',
    )
    .split('\n')
    .filter((line) => line !== '')
    .filter((line) => !/^step '[^']+' [\w :=./-]+$/u.test(line));
  assert.deepEqual(rest, []);
});
