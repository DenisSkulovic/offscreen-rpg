// Witness: in Model Execution, only the two services that own a settlement settle an attempt.
// Run: node --test scripts/repo-tools/settle-attempt.integration.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SOURCE = path.join(ROOT, 'packages/ai/model-execution/src');
const CALL =
  'export const settled = usage.settlement.settleAttempt(tx, fin);\n';

async function messages(file, text = CALL) {
  const eslint = new ESLint({ cwd: ROOT });
  const [result] = await eslint.lintText(text, {
    filePath: path.join(SOURCE, file),
  });
  return result.messages
    .filter((message) => message.ruleId === 'no-restricted-syntax')
    .map((message) => message.message);
}

test('another file of Model Execution may not settle an attempt', async () => {
  const found = await messages('model-execution.module.ts');
  assert.equal(found.length, 1);
  assert.match(found[0], /settles an attempt/);
});

test('the call budget and the image job service may', async () => {
  assert.deepEqual(await messages('calls/budget/call-budget.service.ts'), []);
  assert.deepEqual(await messages('images/image-job.service.ts'), []);
});

test('the package keeps the checks every TypeScript file has', async () => {
  const text = 'export const value = 1 as never;\n';
  const found = await messages('model-execution.module.ts', text);
  assert.equal(found.length, 1);
});
