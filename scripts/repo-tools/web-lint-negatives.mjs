// Production-rule proof for the direct Web import restrictions: every case is linted through the real
// root eslint config via stdin and a synthetic filename, so no invalid source file exists on disk.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const NATIVE = 'no-restricted-imports';
const GUARD = 'offscreen-web/no-client-server-reach';

/**
 * Pure validation of one eslint JSON report. Returns a list of problems (empty when it matches).
 * `expected` is the exact set of rule IDs; an empty set means a clean file.
 */
export function validateReport({ status, stdout, filename, expected }) {
  const problems = [];
  const wantStatus = expected.length === 0 ? 0 : 1;
  if (status !== wantStatus) problems.push(`exit ${status}, expected ${wantStatus}`);
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    return [...problems, 'report is not JSON'];
  }
  if (!Array.isArray(report) || report.length !== 1) return [...problems, 'report must hold exactly one file'];
  const [file] = report;
  if (path.resolve(file.filePath) !== path.resolve(root, filename)) problems.push(`wrong file ${file.filePath}`);
  const messages = file.messages ?? [];
  if (messages.some((m) => m.fatal || m.ruleId === null)) problems.push('fatal, parser or config diagnostic');
  if (messages.some((m) => m.severity !== 2)) problems.push('non-error severity');
  const got = [...new Set(messages.map((m) => m.ruleId))].sort();
  const want = [...expected].sort();
  if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`rule IDs ${got.join(',') || 'none'}, expected ${want.join(',') || 'none'}`);
  return problems;
}

function selfCheck() {
  const file = path.join(root, 'apps/web/src/features/x.ts');
  const good = JSON.stringify([{ filePath: file, messages: [{ ruleId: NATIVE, severity: 2 }] }]);
  const controls = [
    ['wrong file', { status: 1, stdout: good.replace('features/x.ts', 'features/y.ts'), filename: 'apps/web/src/features/x.ts', expected: [NATIVE] }],
    ['wrong rule', { status: 1, stdout: good, filename: 'apps/web/src/features/x.ts', expected: [GUARD] }],
    ['exit 2', { status: 2, stdout: good, filename: 'apps/web/src/features/x.ts', expected: [NATIVE] }],
    ['fatal parser', { status: 1, stdout: JSON.stringify([{ filePath: file, messages: [{ ruleId: null, fatal: true, severity: 2 }] }]), filename: 'apps/web/src/features/x.ts', expected: [NATIVE] }],
    ['malformed JSON', { status: 1, stdout: 'not json', filename: 'apps/web/src/features/x.ts', expected: [NATIVE] }],
    ['empty array', { status: 1, stdout: '[]', filename: 'apps/web/src/features/x.ts', expected: [NATIVE] }],
  ];
  for (const [name, input] of controls) {
    if (validateReport(input).length === 0) throw new Error(`validator accepted: ${name}`);
  }
  if (validateReport({ status: 1, stdout: good, filename: 'apps/web/src/features/x.ts', expected: [NATIVE] }).length !== 0) {
    throw new Error('validator rejected a matching report');
  }
}

const APP = 'apps/web/src/features/lint-fixture';
const LIB = 'packages/web/authn/src/lint-fixture';
const DS = 'packages/web/design-system/src/lint-fixture';
const WRAPPER = 'apps/web/src/server/lint-fixture';
const APP_PROD = 'apps/web/src/lint-fixture';
const reexport = (s) => `export { x } from '${s}';\n`;
const importOf = (s) => `import { x } from '${s}';\nexport const check = x;\n`;

const cases = [];
let n = 0;
const add = (filename, source, expected) => cases.push({ filename, source, expected });
const ext = (base) => `${base}-${(n += 1)}.ts`;

// Direct deny set: every specifier, static reexport and import, app browser scope and grouped library.
const denied = [
  '@offscreen/object-storage', '@offscreen/object-storage/private', '@offscreen/story-engine', '@offscreen/story-engine/private',
  '@offscreen/cache', '@offscreen/cache/internal', '@offscreen/text-versioning', '@offscreen/text-versioning/internal',
  '@offscreen/models', '@offscreen/models/internal', '@offscreen/agents', '@offscreen/agents/internal',
  '@offscreen/db', '@offscreen/admin', '@offscreen/application', '@offscreen/storyteller', '@offscreen/workflows', '@offscreen/worker', '@offscreen/game-authority-protocol',
  '@offscreen/authn', '@offscreen/authn/db',
  '@offscreen/stories', '@offscreen/stories/db', '@offscreen/stories/schemas/internal',
  '@offscreen/story-play', '@offscreen/story-play/db', '@offscreen/story-play/reads',
  '@/src/server', '@/src/server/reader', '../src/server/reader', '../server/reader', './nested/server/reader',
  'node:fs', 'fs', 'fs/promises',
];
for (const spec of denied) {
  add(ext(LIB), reexport(spec), [NATIVE]);
  add(ext(LIB), importOf(spec), [NATIVE]);
  add(ext(APP), `'use client';\n${reexport(spec)}`, [NATIVE]);
  add(ext(APP), `'use client';\n${importOf(spec)}`, [NATIVE, GUARD]);
}
add(ext(LIB), "import 'server-only';\nexport {};\n", [NATIVE]);
add(ext(APP), "'use client';\nimport 'server-only';\nexport {};\n", [NATIVE, GUARD]);

// Non-browser app production files keep the app-wide and story-interface restrictions.
for (const spec of ['@offscreen/story-interface/campaign-holds', '@offscreen/story-interface/scene-publication', '@offscreen/db']) {
  add(ext(APP_PROD), importOf(spec), [NATIVE]);
}

// `apps/web/app` `'use client'` files are not dependency-cruiser roots (it cannot read directives);
// the ESLint guard is their only enforcement (MONO-D01-05 T07). A server component is unrestricted.
const APP_ROUTE = 'apps/web/app/lint-fixture';
add(`${APP_ROUTE}-1.tsx`, "'use client';\nimport { readFile } from 'node:fs';\nexport const check = readFile;\n", [GUARD]);
add(`${APP_ROUTE}-2.tsx`, "'use client';\nimport { x } from '@offscreen/authn';\nexport const check = x;\n", [NATIVE, GUARD]);
add(`${APP_ROUTE}-3.tsx`, "import { readFile } from 'node:fs';\nexport const check = readFile;\n", []);
add(`${APP_ROUTE}-4.tsx`, "'use client';\nimport { x } from '@offscreen/authn/schemas';\nexport const check = x;\n", []);

// Positive controls.
const schemaPositive = [
  "export { memberStorySchema } from '@offscreen/stories/schemas';\n",
  "export type { Publication } from '@offscreen/story-play/schemas';\n",
  "export type { CurrentUser } from '@offscreen/authn/schemas';\n",
  "export { currentUserSchema } from '@offscreen/authn/schemas';\n",
];
for (const src of schemaPositive) {
  add(ext(LIB), src, []);
  add(ext(APP), `'use client';\n${src}`, []);
}
add(ext(APP), "export const check = () => fetch('/api/me');\n", []);
add(`${WRAPPER}-1.ts`, "import 'server-only';\nexport {};\n", []);
add(`${WRAPPER}-2.ts`, "import { readFile } from 'node:fs';\nexport const check = readFile;\n", []);
add(`${WRAPPER}-3.ts`, "import { readFile } from 'fs';\nexport const check = readFile;\n", []);
add(`${APP}-pos.ts`, "import { useId } from 'react';\nexport const check = useId;\n", []);

// Design-system neutral leaf: every capability, Next, auth, app and server specifier is denied.
const dsDenied = [
  '@offscreen/authn/schemas', '@offscreen/authn-web', '@offscreen/db', '@offscreen/models', '@offscreen/cache',
  '@offscreen/object-storage/private', '@offscreen/text-versioning', 'next/link', 'better-auth/react',
  'node:fs', 'fs/promises', '@/src/server/reader',
];
for (const spec of dsDenied) {
  add(ext(DS), reexport(spec), [NATIVE]);
  add(ext(DS), importOf(spec), [NATIVE]);
}
add(ext(DS), "import 'server-only';\nexport {};\n", [NATIVE]);
for (const src of [
  "export { cn } from 'cn';\n",
  "import { Button as Base } from '@base-ui/react/button';\nexport const check = Base;\n",
  "export { Button } from '@base-ui/react/button';\n",
  "import { useId } from 'react';\nexport const check = useId;\n",
  "import type { ReactNode } from 'react';\nexport type Child = ReactNode;\n",
  "import { Button } from './components/button';\nexport const check = Button;\n",
  "export { Button } from './components/button';\n",
]) {
  add(ext(DS), src, []);
}
// Public design-system root stays importable from the app and from AuthN web.
for (const base of [APP, LIB]) {
  add(ext(base), "import { Button } from '@offscreen/design-system';\nexport const check = Button;\n", []);
}

// Hooks and Query rules apply to the app and to the grouped library alike.
const hooks = "import { useState } from 'react';\nexport function Widget({ show }: { show: boolean }) {\n  if (show) useState(0);\n  return null;\n}\n";
const query = "import { useQuery } from '@tanstack/react-query';\nexport function Widget() {\n  const { data, ...rest } = useQuery({ queryKey: ['x'], queryFn: async () => 1 });\n  return <>{data}{String(rest.isPending)}</>;\n}\n";
for (const base of [APP, LIB, DS]) {
  add(`${base}-hooks.tsx`, hooks, ['react-hooks/rules-of-hooks']);
  add(`${base}-query.tsx`, query, ['@tanstack/query/no-rest-destructuring']);
}

// Computed import() and require() are refused (design 4.4) in browser, schema and workflow roots; literal specifiers stay clean.
const COMPUTED = 'no-restricted-syntax';
const computedRoots = [
  'packages/web/authn/src/lint-computed',
  'apps/web/app/lint-computed',
  'apps/web/src/features/lint-computed',
  'packages/domain/story-play/src/schemas/lint-computed',
  'packages/domain/story-play/src/workflows/lint-computed',
];
const computedSources = [
  ['import', 'export const load = (x: string) => import(x);\n', [COMPUTED]],
  ['require', 'declare const require: (s: string) => unknown;\nexport const load = (x: string) => require(x);\n', [COMPUTED]],
  ['template', 'export const load = (x: string) => import(`./${x}`);\n', [COMPUTED]],
  ['literal-import', "export const load = () => import('./a');\n", []],
  ['literal-require', "declare const require: (s: string) => unknown;\nexport const load = () => require('./a');\n", []],
];
for (const root of computedRoots) {
  for (const [label, source, expected] of computedSources) add(`${root}-${label}.ts`, source, expected);
}
add('apps/web/src/server/lint-computed-import.ts', 'export const load = (x: string) => import(x);\n', []);

function run({ filename, source, expected }) {
  const result = spawnSync(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    ['exec', 'eslint', '--stdin', '--stdin-filename', filename, '--format', 'json', '--max-warnings', '0'],
    { cwd: root, encoding: 'utf8', input: source, shell: process.platform === 'win32' },
  );
  return validateReport({ status: result.status, stdout: result.stdout ?? '', filename, expected });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  selfCheck();
  let failed = 0;
  for (const c of cases) {
    const problems = run(c);
    if (problems.length > 0) {
      failed += 1;
      console.error(`FAIL ${c.filename}: ${problems.join('; ')}\n${c.source}`);
    }
  }
  if (failed > 0) {
    console.error(`${failed} of ${cases.length} web lint cases failed.`);
    process.exit(1);
  }
  console.log(`Web lint production-rule cases passed (${cases.length}).`);
}
