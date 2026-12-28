// Witness: the rules this repository adds to Oxlint refuse what they are for, and no more. Only the
// text is linted; no file changes.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { lint, ROOT } from './lint-fixtures.ts';

// Oxlint starts once for all cases that wait together.
vi.setConfig({ testTimeout: 60_000 });

/** What the rule says about `text` as the content of the file. */
async function found(name: string, file: string, text: string) {
  const findings = await lint(file, text);
  return findings
    .filter(({ rule }) => rule === name)
    .map(({ message }) => message);
}

/** Any TypeScript file inside a workspace project. */
const ANY_FILE = 'packages/foundation/cache/src/index.ts';
const MODEL_EXECUTION = 'packages/ai/model-execution/src';
const HOST_FILE = 'apps/web/app/error.tsx';

describe.concurrent('double assertions', () => {
  const refusals = (text: string) =>
    found('offscreen/no-restricted-syntax', ANY_FILE, text);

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

describe.concurrent('disabling a rule', () => {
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

describe.concurrent('comments that switch lint off', () => {
  test('a comment that names no rule is refused', async () => {
    expect(
      await found(
        '@eslint-community/eslint-comments/no-unlimited-disable',
        ANY_FILE,
        `// eslint-disable-next-line\nconsole.log(1);\n`,
      ),
    ).toHaveLength(1);
  });

  test('an exception that excuses nothing is refused', async () => {
    const text = `// eslint-disable-next-line no-console -- a reason\nexport const a = 1;\n`;
    const findings = await lint(ANY_FILE, text);

    expect(findings.map(({ message }) => message)).toContainEqual(
      expect.stringMatching(/Unused eslint-disable directive/),
    );
  });
});

describe.concurrent('settling an attempt in Model Execution', () => {
  const settles =
    'export const settled = usage.settlement.settleAttempt(tx, fin);\n';
  const refusals = (file: string, text = settles) =>
    found('offscreen/no-restricted-syntax', `${MODEL_EXECUTION}/${file}`, text);

  test('another file of Model Execution may not settle an attempt', async () => {
    expect(await refusals('model-execution.module.ts')).toEqual([
      expect.stringMatching(/settles an attempt/),
    ]);
  });

  test('calls/budget/call-budget.service.ts may settle an attempt', async () => {
    expect(await refusals('calls/budget/call-budget.service.ts')).toEqual([]);
  });

  test('the package keeps the checks every TypeScript file has', async () => {
    const text = 'export const value = 1 as never;\n';
    expect(await refusals('model-execution.module.ts', text)).toHaveLength(1);
  });
});

describe.concurrent('settling an attempt in Image Jobs', () => {
  const settles =
    'export const settled = usage.settlement.settleAttempt(tx, fin);\n';
  const refusals = (file: string) =>
    found(
      'offscreen/no-restricted-syntax',
      `packages/ai/image-jobs/src/${file}`,
      settles,
    );

  test('another file of Image Jobs may not settle an attempt', async () => {
    expect(await refusals('image-jobs.module.ts')).toEqual([
      expect.stringMatching(/settles an attempt/),
    ]);
  });

  test('image-job-transaction.service.ts may settle an attempt', async () => {
    expect(await refusals('image-job-transaction.service.ts')).toEqual([]);
  });
});

describe.concurrent('web conventions', () => {
  const feature = 'packages/web/billing/src/index.ts';
  const view = 'packages/web/billing/src/screens/billing-screen.tsx';
  const syntax = 'offscreen-web/restricted-syntax';
  const imports = 'no-restricted-imports';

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
      '@typescript-eslint/strict-boolean-expressions',
      view,
      `export const View = (p: { n: number }) => <p>{p.n && <b />}</p>;\n`,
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

describe.concurrent('what each kind of web file may hold', () => {
  const billing = 'packages/web/billing/src';
  const files = {
    screen: `${billing}/screens/billing-screen.tsx`,
    component: `${billing}/components/membership-actions.tsx`,
    hook: `${billing}/hooks/use-membership-action.ts`,
    topic: `${billing}/refusals.ts`,
    entry: `${billing}/index.ts`,
    serverEntry: `${billing}/server/index.ts`,
    server: `${billing}/server/billing-loader.ts`,
    spec: `${billing}/screens/billing-screen.spec.tsx`,
    page: 'apps/web/app/sign-in/page.tsx',
    layout: 'apps/web/app/layout.tsx',
    error: HOST_FILE,
    leaveWarning: 'packages/web/design-system/src/hooks/use-leave-warning.ts',
    designSystem: 'packages/web/design-system/src/components/button.tsx',
    transport: 'packages/web/http/src/json-client.ts',
  };
  type Place = keyof typeof files;
  const syntax = 'offscreen-web/feature-syntax';
  const kind = 'offscreen-web/file-kind-syntax';
  const globals = 'no-restricted-globals';
  const properties = 'no-restricted-properties';
  const classes = 'better-tailwindcss/no-restricted-classes';

  const view = (markup: string) => `export const view = ${markup};\n`;
  const uses = (hook: string, module = 'react') =>
    `import { ${hook} } from '${module}';\nexport const used = ${hook};\n`;

  test.each<[string, string, Place, string]>([
    ['a raw request', globals, 'hook', `export const a = fetch('/api');\n`],
    [
      'a raw request through window',
      properties,
      'screen',
      `export const a = window.fetch('/api');\n`,
    ],
    [
      'a raw event stream',
      globals,
      'hook',
      `export const a = new EventSource('/api');\n`,
    ],
    [
      'a question of the browser',
      properties,
      'hook',
      `export const a = window.confirm('Leave?');\n`,
    ],
    [
      'a warning before leaving',
      syntax,
      'hook',
      `window.addEventListener('beforeunload', () => undefined);\n`,
    ],
    ['a raw control', syntax, 'component', view('<textarea />')],
    ['a form checked by the browser', syntax, 'component', view('<form />')],
    [
      'a link that says it is a button',
      syntax,
      'component',
      view('<Button render={<Link href="/" />}>Go</Button>'),
    ],
    [
      'a date in the zone of the server',
      syntax,
      'topic',
      `export const a = new Date().toLocaleDateString('en');\n`,
    ],
    [
      'a date formatted by itself',
      syntax,
      'topic',
      `export const a = new Intl.DateTimeFormat('en');\n`,
    ],
    [
      'wording from a problem',
      syntax,
      'screen',
      `export const say = (error: { problem: { title: string } }) => error.problem.title;\n`,
    ],
    ['a value memoized by hand', syntax, 'screen', uses('useMemo')],
    [
      'a component as an arrow function',
      syntax,
      'component',
      `export const Card = () => <p>One</p>;\n`,
    ],
    [
      'props marked Readonly',
      syntax,
      'component',
      `export function Card({ a }: Readonly<{ a: string }>) { return <p>{a}</p>; }\n`,
    ],
    ['an effect in a screen', kind, 'screen', uses('useEffect')],
    [
      'a command in a component',
      kind,
      'component',
      uses('useMutation', '@tanstack/react-query'),
    ],
    [
      'a hook in a component',
      kind,
      'component',
      `export function useOpen() { return true; }\n`,
    ],
    ['React in a topic file', kind, 'topic', uses('useState')],
    [
      'Next in a topic file',
      kind,
      'topic',
      uses('useRouter', 'next/navigation'),
    ],
    ['code in an entry', kind, 'entry', `export const a = 1;\n`],
    ['code in a server entry', kind, 'serverEntry', `export const a = 1;\n`],
    [
      'a server file the browser could import',
      kind,
      'server',
      `export const a = 1;\n`,
    ],
    [
      'page props typed by hand',
      kind,
      'page',
      `export function Page(props: { params: Promise<{ id: string }> }) { return props; }\n`,
    ],
    [
      'a host import that leaves the routes',
      kind,
      'layout',
      `export { a } from '../src/server/session';\n`,
    ],
    [
      'a host import of a page that leaves the routes',
      kind,
      'page',
      `import { a } from '../../src/server/session';\nexport const b = a;\n`,
    ],
    [
      'an error page that only draws again',
      kind,
      'error',
      `export function RootError({ reset }: { reset: () => void }) { return reset; }\n`,
    ],
    [
      'an error page that imports the host by path',
      kind,
      'error',
      `import { a } from '../src/telemetry/routes';\nexport const b = a;\n`,
    ],
    [
      'a query function called by a case',
      kind,
      'spec',
      `export const read = (options: { queryFn: () => string }) => options.queryFn();\n`,
    ],
    [
      'a font of another host',
      'no-restricted-imports',
      'layout',
      `import { Inter } from 'next/font/google';\nexport const font = Inter;\n`,
    ],
    [
      'an event no person makes',
      'testing-library/prefer-user-event',
      'spec',
      `import { fireEvent } from '@testing-library/react';\nfireEvent.click(document.body);\n`,
    ],
    [
      'a silenced dependency rule',
      '@eslint-community/eslint-comments/no-restricted-disable',
      'hook',
      `// eslint-disable-next-line react-hooks/exhaustive-deps -- once\nexport const a = 1;\n`,
    ],
  ])('%s is refused', async (_, rule, place, text) => {
    const messages = await found(rule, files[place], text);
    expect(messages.length).toBeGreaterThan(0);
  });

  test.each([
    ['a layer', 'z-10'],
    ['a layer under a variant', 'hover:-z-1'],
    ['a color in brackets', 'text-[#123456]'],
    ['a space in brackets', 'sm:p-[13px]'],
    ['a width in brackets', 'w-[347px]'],
    ['a margin on the left', 'ml-2'],
    ['a border on the right', 'md:border-r'],
    ['a text on the right', 'text-right'],
  ])('%s is refused in a feature', async (_, name) => {
    const text = view(`<p className="${name}" />`);
    expect(await found(classes, files.component, text)).toHaveLength(1);
  });

  test.each([
    'grid-cols-[auto_1fr]',
    'max-h-[85dvh]',
    'sm:h-[50dvh]',
    'aria-[current]:font-semibold',
    'ms-2 ps-2 text-end border-e',
    'mx-auto left-1/2',
  ])('the classes %s are accepted in a feature', async (names) => {
    const text = view(`<p className="${names}" />`);
    expect(await found(classes, files.component, text)).toEqual([]);
  });

  test.each<[string, string, Place, string]>([
    [
      'the transport may send a request',
      globals,
      'transport',
      `export const a = fetch('/api');\n`,
    ],
    [
      'the leave warning may ask',
      properties,
      'leaveWarning',
      `export const a = window.confirm('Leave?');\n`,
    ],
    [
      'a local variable named as a global is not one',
      globals,
      'hook',
      `export const a = (confirm: () => void) => { confirm(); };\n`,
    ],
    [
      'the design system may draw a control',
      syntax,
      'designSystem',
      view('<textarea />'),
    ],
    [
      'the design system may set a layer',
      classes,
      'designSystem',
      view('<p className="z-10" />'),
    ],
    ['a hook may hold an effect', kind, 'hook', uses('useEffect')],
    [
      'an entry may export',
      kind,
      'serverEntry',
      `import 'server-only';\nexport { a } from './billing-loader';\n`,
    ],
    [
      'a page may take the props of Next',
      kind,
      'page',
      `import { a } from '@/src/server/session';\nexport const Page = (props: PageProps<'/sign-in'>) => [a, props];\n`,
    ],
  ])('%s', async (_, rule, place, text) => {
    expect(await found(rule, files[place], text)).toEqual([]);
  });
});

describe('dependency rules of the web packages', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'web-deps-'));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** The imports that this repository's own dependency rules refuse in a small one. */
  function refusals(sources: Record<string, string>) {
    const all: Record<string, string> = {
      'pnpm-workspace.yaml': 'packages: []\n',
      'apps/web/tsconfig.json': '{ "files": ["page.ts"] }\n',
      ...sources,
    };
    for (const [file, text] of Object.entries(all)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
    copyFileSync(
      path.join(ROOT, '.dependency-cruiser.cjs'),
      path.join(root, '.dependency-cruiser.cjs'),
    );
    const command = path.join(
      ROOT,
      'packages/foundation/config/bin/lint-deps.ts',
    );
    const { stdout, stderr } = spawnSync(process.execPath, [command, '--all'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(stderr).toBe('');
    return stdout.split('\n').filter((line) => line.includes(' → '));
  }

  test('a file does not import an entry of its own package, and test support stays in tests', () => {
    const one = 'export const one = 1;\n';
    const demo = 'packages/web/demo/src';
    expect(
      refusals({
        'packages/web/demo/package.json': '{}',
        [`${demo}/index.ts`]: `export { card } from './components/card';\n`,
        [`${demo}/one.ts`]: one,
        [`${demo}/components/card.ts`]: `import { one } from '../one';\nexport const card = one;\n`,
        [`${demo}/components/index.ts`]: `export { card } from './card';\n`,
        [`${demo}/components/own-entry.ts`]: `import { card } from '..';\nexport const own = card;\n`,
        [`${demo}/screens/barrel.ts`]: `import { card } from '../components';\nexport const barrel = card;\n`,
        [`${demo}/screens/fake.ts`]: `import { fake } from '../testing';\nexport const screen = fake;\n`,
        [`${demo}/screens/fake.spec.ts`]: `import { fake } from '../testing/fake';\nexport const tested = fake;\n`,
        [`${demo}/testing/index.ts`]: `export { fake } from './fake';\n`,
        [`${demo}/testing/fake.ts`]: `export const fake = 1;\n`,
      }).toSorted(),
    ).toEqual([
      `testing-subpath-test-only: ${demo}/screens/fake.ts → ${demo}/testing/index.ts`,
      `web-package-one-entry: ${demo}/components/own-entry.ts → ${demo}/index.ts`,
      `web-package-one-entry: ${demo}/screens/barrel.ts → ${demo}/components/index.ts`,
      `web-package-one-entry: ${demo}/screens/fake.ts → ${demo}/testing/index.ts`,
    ]);
  });
});
