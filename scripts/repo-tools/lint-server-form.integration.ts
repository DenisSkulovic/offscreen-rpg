// Witness: eslint.server.config.mjs refuses each form the rules in .agents/rules/{typescript,sql,
// testing}.md forbid, and accepts the form they ask for. Only text is linted; no file changes.
import path from 'node:path';

import { ESLint } from 'eslint';
import { beforeAll, expect, test } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PACKAGE = 'packages/foundation/cache';
const SERVICE = `${PACKAGE}/src/command.client.ts`;
const RULES = `${PACKAGE}/src/redis-config.rules.ts`;
const SPEC = `${PACKAGE}/src/redis-config.rules.spec.ts`;
const eslint = new ESLint({ cwd: ROOT });

interface Refused {
  readonly rule: string;
  readonly code: string;
  readonly file?: string;
}

/** The rules that refuse `code` as the content of `file`, each once. */
async function refusing(file: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(`${code}\n`, {
    filePath: path.join(ROOT, file),
  });
  const messages = results.flatMap((result) => result.messages);
  return [...new Set(messages.map(({ ruleId }) => ruleId ?? 'parse error'))];
}

// The first file makes ESLint load the package's whole TypeScript program.
beforeAll(async () => {
  await refusing(SERVICE, '');
});

const FORM = 'offscreen-server/file-form';
const SQL = 'offscreen-server/sql-form';
const CASE = 'offscreen-server/spec-form';
const TEST = `import { expect, test } from 'vitest';\n`;
const DECLARED = 'declare const sql: (text: TemplateStringsArray) => string;\n';

test.each<Refused>([
  {
    rule: FORM,
    code: 'interface A { readonly a: 1 }\nexport interface B { readonly a: A }',
  },
  { rule: FORM, code: 'const A = 1;\nexport interface B { readonly a: 1 }' },
  {
    rule: FORM,
    code: 'export function a(): number { return B; }\nconst B = 1;',
  },
  {
    rule: FORM,
    code: 'function a(): number { return 1; }\nexport function b(): number { return a(); }',
  },
  { rule: FORM, code: 'export interface A { a: 1 }' },
  { rule: FORM, code: 'export type A = Readonly<{ a: 1 }>;' },
  {
    rule: FORM,
    code: 'export function findA(a: string): string | null { return a; }',
  },
  { rule: FORM, code: 'export function getA(): number { return 1; }' },
  {
    rule: FORM,
    code: 'export async function wait(): Promise<void> { await new Promise((done) => setTimeout(done, 1)); }',
  },
  {
    rule: FORM,
    code: 'export function readA(a: string): unknown { try { return JSON.parse(a); } catch { return undefined; } }',
  },
  {
    rule: FORM,
    code: 'export async function a(b: Promise<void>): Promise<void> { await b.catch(() => undefined); }',
  },
  {
    rule: 'offscreen-server/error-place',
    code: 'export class A extends Error {}',
  },
  {
    rule: 'offscreen-server/named-function',
    code: 'export const a = (): number => 1;',
  },
  {
    rule: 'offscreen-server/hidden-clock',
    file: RULES,
    code: 'export function a(): number { return Date.now(); }',
  },
  { rule: 'no-console', code: `console.warn('a');` },
  {
    rule: 'no-restricted-properties',
    code: `export const A = process.env['A'];`,
  },
  {
    rule: '@typescript-eslint/strict-boolean-expressions',
    code: `export function a(b?: string): number { return b ? 1 : 2; }`,
  },
  {
    rule: '@typescript-eslint/return-await',
    code: 'export async function a(b: Promise<number>): Promise<number> { return b; }',
  },
  { rule: SQL, code: `${DECLARED}export const A = sql\`a is null\`;` },
  { rule: SQL, code: `${DECLARED}export const A = sql\`SELECT 1\`;` },
  { rule: SQL, code: `${DECLARED}export const A = sql\`a JOIN b ON true\`;` },
  { rule: SQL, code: `${DECLARED}export const A = sql\`usage_day AS u\`;` },
  { rule: SQL, code: `${DECLARED}export const A = sql\`a BETWEEN 1 AND 2\`;` },
  {
    rule: SQL,
    code: `${DECLARED}export const A = sql\`a NOT IN (SELECT 1)\`;`,
  },
  {
    rule: SQL,
    code: `export async function a(b: { query: (text: string) => Promise<void> }): Promise<void> { await b.query('SELECT 1'); }`,
  },
  {
    rule: 'sql/format',
    code: `${DECLARED}export const A = sql\`\n  SELECT a, b FROM c\n\`;`,
  },
])('$rule refuses $code', async ({ rule, code, file = SERVICE }) => {
  expect(await refusing(file, code)).toContain(rule);
});

test.each<Refused>([
  {
    rule: 'no-restricted-imports',
    code: `import { describe } from 'vitest';\ndescribe('a', () => undefined);`,
  },
  {
    rule: 'no-restricted-imports',
    code: `import assert from 'node:assert/strict';\nassert.ok(1);`,
  },
  {
    rule: 'vitest/valid-title',
    code: `${TEST}test('works', () => { expect(1).toBe(1); });`,
  },
  {
    rule: 'vitest/valid-title',
    code: `${TEST}test('CA-1: works', () => { expect(1).toBe(1); });`,
  },
  {
    rule: 'vitest/no-restricted-matchers',
    code: `${TEST}test('CA-1 a', () => { expect([1]).toEqual([1]); });`,
  },
  {
    rule: 'vitest/expect-expect',
    code: `${TEST}test('CA-1 a', () => undefined);`,
  },
  {
    rule: 'vitest/require-to-throw-message',
    code: `${TEST}test('CA-1 a', () => { expect(() => JSON.parse('')).toThrow(); });`,
  },
  {
    rule: CASE,
    code: `${TEST}for (const a of [1]) { test('CA-1 a', () => { expect(a).toBe(1); }); }`,
  },
  {
    rule: CASE,
    code: `${TEST}test('CA-1 a', () => { for (const a of [1]) { expect(a).toBe(1); } });`,
  },
  {
    rule: CASE,
    code: `${TEST}test('CA-1 a', () => { expect('ab'.includes('a')).toBe(true); });`,
  },
  {
    rule: CASE,
    code: `${TEST}test('CA-1 a', () => { expect(1).toBe(1); });\nconst A = 1;\nvoid A;`,
  },
  {
    rule: CASE,
    code: `import { expect, test, vi } from 'vitest';\nvi.mock('./a.js');\ntest('CA-1 a', () => { expect(1).toBe(1); });`,
  },
  {
    rule: CASE,
    code: `${TEST}test('CA-1 a', () => { expect({} as Error).toStrictEqual({}); });`,
  },
  {
    rule: 'offscreen-server/spec-chance',
    code: `${TEST}test('CA-1 a', () => { expect(new Date()).toBeDefined(); });`,
  },
  {
    rule: 'max-lines',
    code: `${TEST}${'expect(1).toBe(1);\n'.repeat(400)}`,
  },
])('in a unit spec, $rule refuses $code', async ({ rule, code }) => {
  expect(await refusing(SPEC, code)).toContain(rule);
});

const GOOD_SERVICE = `export interface Row {
  readonly id: string;
  readonly deletedAt: Date | null;
}

interface Database {
  readonly query: (text: string) => Promise<readonly Row[]>;
}

const PAGE = 50;

/** Reads rows. */
export class RowRepository {
  constructor(private readonly db: Database) {}

  async findRow(id: string): Promise<Row | undefined> {
    const rows = await this.db.query(\`
      SELECT
        id,
        deleted_at
      FROM
        usage_row
      WHERE
        deleted_at IS NULL
        AND "day" >= now()
      LIMIT
        50
    \`);
    return rows.slice(0, PAGE).find((row) => row.id === id);
  }
}`;

const GOOD_SPEC = `import { expect, test } from 'vitest';

interface Setup {
  readonly add: (a: number, b: number) => number;
}

function setup(): Setup {
  return { add: (a, b) => a + b };
}

test('CA-1 CA-2 a sum is the two values together: always', () => {
  const { add } = setup();

  expect(add(1, 2)).toBe(3);
});

test.each([
  { given: 'zero', value: 0 },
  { given: 'one', value: 1 },
])('CA-3 $given is kept', ({ value }) => {
  const { add } = setup();
  const read = (): number => add(value, 0);

  expect(read()).toBe(value);
});`;

test.each([
  {
    given: 'a repository in the written form',
    file: SERVICE,
    code: GOOD_SERVICE,
  },
  { given: 'a unit spec in the written form', file: SPEC, code: GOOD_SPEC },
])('$given is accepted', async ({ file, code }) => {
  expect(await refusing(file, code)).toStrictEqual([]);
});

test('a rule of form cannot be disabled in a file', async () => {
  const code = `// eslint-disable-next-line offscreen-server/named-function -- shorter
export const a = (): number => 1;`;

  expect(await refusing(SERVICE, code)).toContain(
    '@eslint-community/eslint-comments/no-restricted-disable',
  );
});

test('a unit that is not converted yet keeps the lint it had', async () => {
  expect(
    await refusing(
      'packages/foundation/db/src/index.ts',
      'export const A = (): number => 1;',
    ),
  ).toStrictEqual([]);
});
