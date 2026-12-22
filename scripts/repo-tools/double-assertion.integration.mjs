// Witness: a double assertion is refused; a checked narrowing is not.
// Run: node --test scripts/repo-tools/double-assertion.integration.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
// Any TypeScript file inside a workspace project; only its text is replaced.
const HOST = path.join(ROOT, 'packages/foundation/cache/src/index.ts');

async function messages(text) {
  const eslint = new ESLint({ cwd: ROOT });
  const [result] = await eslint.lintText(text, { filePath: HOST });
  return result.messages.filter(
    (message) => message.ruleId === 'no-restricted-syntax',
  );
}

for (const middle of ['unknown', 'any', 'never']) {
  test(`as ${middle} as T is refused`, async () => {
    const found = await messages(
      `export const value = 1 as ${middle} as string;\n`,
    );
    assert.ok(found.length >= 1);
    assert.match(found[0].message, /double assertion/);
  });
}

test('as never is refused', async () => {
  const found = await messages('export const value = 1 as never;\n');
  assert.equal(found.length, 1);
});

test('a single assertion and a guard are not refused', async () => {
  const found = await messages(
    `const input: unknown = 1;
export const value = typeof input === 'number' ? input : 0;
export const label = 'a' as string;
`,
  );
  assert.equal(found.length, 0);
});
