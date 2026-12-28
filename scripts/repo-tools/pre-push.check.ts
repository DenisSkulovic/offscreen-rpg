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
const [, body = ''] = hook.split(/^coverage\(\) \{$[\s\S]*?^\}$/mu);

/** The two steps beside each other, whose failures are collected before the push goes on. */
const BESIDE = `step 'structure gate' structure_gate >"$report" 2>&1 &
gate_job=$!
step 'documentation' pnpm -s docs:check &
documents_job=$!
failed=0
wait "$documents_job" || failed=1
wait "$gate_job" || failed=1
cat "$report"
[ "$failed" = 0 ] || exit 1
`;

test('the push hook runs exactly the listed steps, in their order', () => {
  const [steps = []] = readTables('What runs locally');
  const listed = steps.map((line) => {
    const [step = '', command = ''] = toCells(line, 2);
    return `${step}: ${toCode(command, true).join()}`;
  });
  const run = Array.from(
    body.matchAll(/^step '([^']+)' (.+?)(?: >"\$report" 2>&1)?(?: &)?$/gmu),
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
  assert.equal(body.split(BESIDE).length, 2);
  const rest = body
    .replace(BESIDE, '')
    .replace(
      /^if \[ -n "\$\(git status --porcelain\)" \]; then$[\s\S]*?^fi$/mu,
      '',
    )
    .split('\n')
    .filter((line) => line !== '')
    .filter((line) => !/^step '[^']+' [\w :=.-]+$/u.test(line));
  assert.deepEqual(rest, [
    'report=$(git rev-parse --git-path pre-push-structure.log)',
  ]);
});
