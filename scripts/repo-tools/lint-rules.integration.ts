// Witness: the rules this repository adds to ESLint refuse what they are for, and no more. Only the
// text is linted; no file changes.
import path from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, test } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd: ROOT });

/** What the rule says about `text` as the content of the file. */
async function found(rule: string, file: string, text: string) {
  const results = await eslint.lintText(text, {
    filePath: path.join(ROOT, file),
  });
  return results
    .flatMap(({ messages }) => messages)
    .filter(({ ruleId }) => ruleId === rule)
    .map(({ message }) => message);
}

/** Any TypeScript file inside a workspace project. */
const ANY_FILE = 'packages/foundation/cache/src/index.ts';
const MODEL_EXECUTION = 'packages/ai/model-execution/src';

// The first file of a package makes ESLint load that package's whole TypeScript program.
beforeAll(async () => {
  await found('', ANY_FILE, '');
  await found('', `${MODEL_EXECUTION}/model-execution.module.ts`, '');
});

describe('double assertions', () => {
  const refusals = (text: string) =>
    found('no-restricted-syntax', ANY_FILE, text);

  test.each(['unknown', 'any', 'never'])(
    'as %s as T is refused',
    async (middle) => {
      const said = await refusals(
        `export const value = 1 as ${middle} as string;\n`,
      );
      expect(said).toContainEqual(expect.stringMatching(/double assertion/));
    },
  );

  test('as never is refused', async () => {
    expect(await refusals('export const value = 1 as never;\n')).toHaveLength(
      1,
    );
  });

  test('a single assertion and a guard are not refused', async () => {
    const said = await refusals(
      `const input: unknown = 1;
export const value = typeof input === 'number' ? input : 0;
export const label = 'a' as string;
`,
    );
    expect(said).toEqual([]);
  });
});

describe('disabling a rule', () => {
  const refusals = (rule: string, code: string) =>
    found(
      '@eslint-community/eslint-comments/no-restricted-disable',
      'scripts/repo-tools/sample.mjs',
      `// eslint-disable-next-line ${rule} -- a reason\n${code}\n`,
    );

  test('a disable of a correctness-boundary rule is refused', async () => {
    expect(
      await refusals(
        '@typescript-eslint/no-explicit-any',
        'export const value = 1;',
      ),
    ).toHaveLength(1);
  });

  test('a described disable of a project-default rule is still allowed', async () => {
    expect(
      await refusals('no-control-regex', 'export const pattern = /[\\x00]/;'),
    ).toEqual([]);
  });
});

describe('settling an attempt in Model Execution', () => {
  const settles =
    'export const settled = usage.settlement.settleAttempt(tx, fin);\n';
  const refusals = (file: string, text = settles) =>
    found('no-restricted-syntax', `${MODEL_EXECUTION}/${file}`, text);

  test('another file of Model Execution may not settle an attempt', async () => {
    expect(await refusals('model-execution.module.ts')).toEqual([
      expect.stringMatching(/settles an attempt/),
    ]);
  });

  test.each([
    'calls/budget/call-budget.service.ts',
    'images/image-job.service.ts',
  ])('%s may settle an attempt', async (file) => {
    expect(await refusals(file)).toEqual([]);
  });

  test('the package keeps the checks every TypeScript file has', async () => {
    const text = 'export const value = 1 as never;\n';
    expect(await refusals('model-execution.module.ts', text)).toHaveLength(1);
  });
});
