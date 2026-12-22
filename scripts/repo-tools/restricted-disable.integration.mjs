// Witness: correctness-boundary eslint-disable comments are refused; D-tier described
// disables are not. Run: node --test scripts/repo-tools/restricted-disable.integration.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SAMPLE = path.join(
  ROOT,
  'scripts/repo-tools/restricted-disable-sample.mjs',
);
const RESTRICTED = '@eslint-community/eslint-comments/no-restricted-disable';

function ruleIds(results) {
  return results.flatMap((file) =>
    file.messages.map((message) => message.ruleId),
  );
}

test('a disable of a correctness-boundary rule is refused', async () => {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintText(
    `// eslint-disable-next-line @typescript-eslint/no-explicit-any -- silence a finding
export const value = 1;
`,
    { filePath: SAMPLE },
  );
  assert.ok(ruleIds(results).includes(RESTRICTED));
});

test('a described disable of a project-default rule is still allowed', async () => {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintText(
    `// eslint-disable-next-line no-control-regex -- control characters are the point
export const pattern = /[\\x00]/;
`,
    { filePath: SAMPLE },
  );
  assert.equal(ruleIds(results).includes(RESTRICTED), false);
});
