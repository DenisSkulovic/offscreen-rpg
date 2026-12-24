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
const STYLES_FILE = 'apps/web/src/navigation/place-link.styles.ts';

// The first file of a package makes ESLint load that package's whole TypeScript program.
beforeAll(async () => {
  await found('', ANY_FILE, '');
  await found('', `${MODEL_EXECUTION}/model-execution.module.ts`, '');
});
// The host's program is the largest, so it has a hook of its own.
beforeAll(async () => {
  await found('', STYLES_FILE, '');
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

describe('web conventions', () => {
  const feature = 'packages/web/billing/src/index.ts';
  const view = 'packages/web/billing/src/screens/billing-screen.tsx';
  const syntax = 'offscreen-web/restricted-syntax';
  const imports = 'no-restricted-imports';

  beforeAll(async () => {
    await found('', feature, '');
  });

  test.each([
    ['a Server Action', syntax, `'use server';\nexport const save = 1;\n`],
    [
      'a second owner of a pending command',
      syntax,
      `import { useActionState } from 'react';\nexport const use = useActionState;\n`,
    ],
    [
      'a suspense read',
      syntax,
      `import { useSuspenseQuery } from '@tanstack/react-query';\nexport const use = useSuspenseQuery;\n`,
    ],
    [
      'an optimized picture',
      imports,
      `import Image from 'next/image';\nexport const Picture = Image;\n`,
    ],
    [
      'a second Markdown renderer',
      imports,
      `import Markdown from 'react-markdown';\nexport const Text = Markdown;\n`,
    ],
    [
      'server code in a client module of a package',
      'offscreen-web/no-client-server-reach',
      `'use client';\nimport 'server-only';\n`,
    ],
  ])('%s is refused', async (_, rule, text) => {
    expect(await found(rule, feature, text)).toHaveLength(1);
  });

  test('raw HTML is refused', async () => {
    const text = `export const Raw = () => <p dangerouslySetInnerHTML={{ __html: '' }} />;\n`;
    expect(await found(syntax, view, text)).toHaveLength(1);
  });

  test('the document viewer may import its Markdown renderer', async () => {
    const text = `import Markdown from 'react-markdown';\nexport const Text = Markdown;\n`;
    expect(
      await found(imports, 'packages/web/document-viewer/src/index.ts', text),
    ).toEqual([]);
  });

  test.each([
    ['a palette color', 'no-unknown-classes', 'bg-red-500'],
    ['a misspelled class', 'no-unknown-classes', 'text-mutedforeground'],
    ['two classes that fight', 'no-conflicting-classes', 'p-2 p-4'],
  ])('%s is refused', async (_, rule, classes) => {
    const text = `export const View = () => <p className="${classes}" />;\n`;
    expect(
      (await found(`better-tailwindcss/${rule}`, view, text)).length,
    ).toBeGreaterThan(0);
  });

  test.each([
    [
      'given to mergeClassName',
      view,
      `export const classes = mergeClassName('bg-red-500');\n`,
    ],
    ['in a constant', feature, `export const cardClassName = 'bg-red-500';\n`],
    [
      'in a styles file',
      STYLES_FILE,
      `export const TEXT_LINK = 'bg-red-500';\n`,
    ],
  ])('a palette color %s is refused', async (_, file, text) => {
    expect(
      await found('better-tailwindcss/no-unknown-classes', file, text),
    ).toHaveLength(1);
  });

  const spec = 'packages/web/billing/src/screens/billing-screen.spec.tsx';
  test.each([
    [
      'better-tailwindcss/enforce-canonical-classes',
      view,
      `export const View = () => <p className="break-words" />;\n`,
    ],
    [
      'better-tailwindcss/no-deprecated-classes',
      view,
      `export const View = () => <p className="rounded" />;\n`,
    ],
    [
      'better-tailwindcss/no-duplicate-classes',
      view,
      `export const View = () => <p className="p-2 p-2" />;\n`,
    ],
    [
      '@eslint-react/no-implicit-key',
      view,
      `export const View = (p: { key: string }) => <p {...p} />;\n`,
    ],
    [
      'testing-library/await-async-queries',
      spec,
      `import { screen } from '@testing-library/react';\nit('x', () => { screen.findByText('a'); });\n`,
    ],
    [
      'jest-dom/prefer-in-document',
      spec,
      `import { screen } from '@testing-library/react';\nit('x', () => { expect(screen.queryByText('a')).toBeNull(); });\n`,
    ],
    [
      '@next/next/no-sync-scripts',
      view,
      `export const View = () => <script src="/a.js" />;\n`,
    ],
  ])('%s runs in a web package', async (rule, file, text) => {
    expect(await found(rule, file, text)).toHaveLength(1);
  });

  test('semantic classes are accepted', async () => {
    const text = `export const View = () => <p className="p-2 text-muted-foreground" />;\n`;
    expect(
      await found('better-tailwindcss/no-unknown-classes', view, text),
    ).toEqual([]);
  });
});
