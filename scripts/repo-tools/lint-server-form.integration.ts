// Witness: oxlint.server.config.ts refuses each form that the rules typescript.md, sql.md (both in
// .agents/stacks/) and .agents/rules/testing.md forbid, and accepts the form they ask for. Only
// text is linted; no file changes.
import { expect, test, vi } from 'vitest';

import { lint } from './lint-fixtures.ts';

// Oxlint starts once for all cases that wait together.
vi.setConfig({ testTimeout: 60_000 });
const PACKAGE = 'packages/foundation/cache';
const SERVICE = `${PACKAGE}/src/command.client.ts`;
const RULES = `${PACKAGE}/src/redis-config.rules.ts`;
const SPEC = `${PACKAGE}/src/redis-config.rules.spec.ts`;
/** A unit outside `CONVERTED`; it takes the next one when this one is converted. */
const UNCONVERTED =
  'packages/domain/story-play/src/attempts/attempt.service.ts';

interface Refused {
  readonly rule: string;
  readonly code: string;
  readonly file?: string;
}

/** The rules that refuse `code` as the content of `file`, each once. */
async function refusing(file: string, code: string): Promise<string[]> {
  const findings = await lint(file, `${code}\n`);
  return [...new Set(findings.map(({ rule }) => rule))];
}

const FORM = 'offscreen-server/file-form';
const SQL = 'offscreen-server/sql-words';
const CASE = 'offscreen-server/spec-form';
const TEST = `import { expect, test } from 'vitest';\n`;
const DECLARED = 'declare const sql: (text: TemplateStringsArray) => string;\n';

test.concurrent.each<Refused>([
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
    rule: FORM,
    code: 'export async function a(b: Promise<number[]>): Promise<number[]> { return await b.catch(() => { return []; }); }',
  },
  {
    rule: FORM,
    code: 'export async function a(b: Promise<number>): Promise<number | undefined> { return await b.then((c) => c, () => undefined); }',
  },
  {
    rule: FORM,
    code: 'export interface A { readonly b: string[] | undefined }',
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
  { rule: SQL, code: `${DECLARED}export const A = sql\`a::UUID\`;` },
  { rule: SQL, code: `${DECLARED}export const A = sql\`a between 1 AND 2\`;` },
  {
    rule: 'offscreen-server/hidden-clock',
    file: RULES,
    code: 'export function a(): string { return crypto.randomUUID(); }',
  },
  {
    rule: FORM,
    code: `interface Has { readonly logger: { readonly warn: (fields: object, text: string) => void } }\nexport function a({ logger }: Has, b: string): void { logger.warn({}, 'a ' + b); }`,
  },
  {
    rule: FORM,
    code: 'export async function a(b: Promise<number[]>): Promise<number[]> { return await b.catch(() => Promise.resolve([])); }',
  },
  {
    rule: FORM,
    code: 'function a(): number { return 1; }\nexport class B { readonly c = a(); }',
  },
  { rule: FORM, code: 'export interface A { readonly b: string[] }' },
  {
    rule: FORM,
    code: `export type A = { kind: 'a' } | { readonly kind: 'b' };`,
  },
  {
    rule: FORM,
    code: 'export interface A { readonly findB: (id: string) => Promise<string | null> }',
  },
  {
    rule: 'offscreen-server/named-function',
    code: 'export const a = function (): number { return 1; };',
  },
  {
    rule: 'sql/format',
    code: `${DECLARED}export const A = sql\`\n  SELECT a, b FROM c\n\`;`,
  },
])('$rule refuses $code', async ({ rule, code, file = SERVICE }) => {
  expect(await refusing(file, code)).toContain(rule);
});

test.concurrent.each<Refused>([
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
    rule: CASE,
    code: `${TEST}test.skipIf(true)('CA-1 a', () => { expect(1).toBe(1); });`,
  },
  {
    rule: 'vitest-js/no-conditional-in-test',
    code: `${TEST}test('CA-1 a', () => { if (Number('1') > 0) { expect(1).toBe(1); } });`,
  },
  {
    rule: 'offscreen-server/spec-chance',
    code: `${TEST}test('CA-1 a', () => { expect(crypto.randomUUID()).toBeDefined(); });`,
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

const GOOD_SQL = `declare const sql: (
  text: TemplateStringsArray,
  ...values: readonly unknown[]
) => string;

export function buildRows(ids: string, zone: string): string {
  return sql\`
    -- the lock is for one payer and not for all
    SELECT
      usage_row.id::uuid,
      usage_row.day,
      (created_at AT TIME ZONE \${zone})::date AS created_on,
      sum(amount) OVER (
        ORDER BY
          created_at ROWS BETWEEN UNBOUNDED PRECEDING
          AND CURRENT ROW
      ) AS total
    FROM
      usage_row
      INNER JOIN payer ON payer.id = usage_row.payer_id
    WHERE
      usage_row.id = ANY (\${ids}::uuid[])
      AND note = 'not on file'
    ORDER BY
      created_at DESC NULLS LAST
  \`;
}`;

const GOOD_TEXT = [
  'declare const sql: (text: TemplateStringsArray) => string;',
  'export const A = sql`$$do not touch this and that$$`;',
  'export const B = sql`$note$not on file$note$`;',
  String.raw`export const C = sql${'`'}E'it\\'s not on file and ok'${'`'};`,
  'export const D = sql`/* not on file */ a::interval`;',
  'export const E = sql`a::timestamp with time zone`;',
].join('\n');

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

test.concurrent.each([
  { given: 'zero', value: 0 },
  { given: 'one', value: 1 },
])('CA-4 $given is kept', ({ value }) => {
  const { add } = setup();
  const read = (): number => add(value, 0);

  expect(read()).toBe(value);
});`;

test.concurrent.each([
  {
    given: 'a repository in the written form',
    file: SERVICE,
    code: GOOD_SERVICE,
  },
  { given: 'a unit spec in the written form', file: SPEC, code: GOOD_SPEC },
  {
    given: 'a statement with types, comments, text and a window',
    file: SERVICE,
    code: GOOD_SQL,
  },
  {
    given: 'a nullable column in what find answers',
    file: SERVICE,
    code: `interface Row { readonly endedAt: Date | null }
export async function findRow(a: Promise<Row>): Promise<Row | undefined> { return await a; }
export function findEnd(a: Date): { readonly endedAt: Date | null } | undefined { return { endedAt: a }; }`,
  },
  {
    given: 'a catch that calculates and throws',
    file: SERVICE,
    code: `export function a(items: readonly string[], log: (a: unknown) => void): void {
  try { log(items); } catch (error) {
    log(items.flatMap((item) => { if (item === '') { return []; } return [item]; }));
    throw error;
  }
}`,
  },
  {
    given: 'a catch that ends the function, and a result that is dropped',
    file: SERVICE,
    code: `export async function a(run: () => Promise<number>, log: () => void): Promise<void> {
  try { await run(); } catch { log(); return; }
  await run().then(() => undefined);
}`,
  },
  {
    given: 'a query that is not SQL',
    file: SERVICE,
    code: `export function a(index: { readonly query: (text: string) => string }): string {
  return index.query(\`what to do for the party and why not\`);
}`,
  },
  {
    given: 'SQL with every kind of quoted text and type',
    file: SERVICE,
    code: GOOD_TEXT,
  },
  {
    given: 'a bound that is cleared when the work ends first',
    file: SERVICE,
    code: `export async function finish(work: Promise<void>): Promise<boolean> {
  return await new Promise((resolve) => {
    const timer = setTimeout(() => { resolve(false); }, 5000);
    work.then(() => { clearTimeout(timer); resolve(true); }, () => { clearTimeout(timer); resolve(false); });
  });
}`,
  },
  {
    given: 'the entry of a program',
    file: 'packages/foundation/db/src/migrations/migrate.entry.ts',
    code: 'console.log(process.env.HOME);',
  },
  {
    given: 'a statement that is not built yet',
    file: SPEC,
    code: `import { test } from 'vitest';\ntest.todo('CA-1 a value is kept');`,
  },
  {
    given: 'an error class with a constructor of its own',
    file: 'packages/commerce/usage/src/money/money.errors.ts',
    code: `/** A notice. */
export class NoticeError extends Error {
  override readonly name = 'NoticeError';

  constructor(readonly code: 'late' | 'lost') {
    super(code);
  }
}`,
  },
  {
    given: 'a member named as a library demands',
    file: SERVICE,
    code: 'export class A { constructor(private readonly b: number) {}\n get(): number { return this.b; } }',
  },
  {
    given: 'a case that shows that nothing is thrown',
    file: SPEC,
    code: `import { test } from 'vitest';\ntest('CA-1 a number is read', () => { JSON.parse('1'); });`,
  },
])('$given is accepted', async ({ file, code }) => {
  expect(await refusing(file, code)).toStrictEqual([]);
});

const DATABASE = `declare const a: object;
interface Statement extends Promise<void> {
  readonly where: (id: string) => Statement;
  readonly set: (row: object) => Statement;
  readonly returning: () => Statement;
}
interface Tx {
  readonly delete: (table: object) => Statement;
  readonly update: (table: object) => Statement;
}
`;

test.concurrent.each<Refused>([
  {
    rule: 'offscreen-server/mistakes',
    code: `${DATABASE}export async function b(tx: Tx): Promise<void> { await tx.delete(a); }`,
  },
  {
    rule: 'offscreen-server/mistakes',
    code: `${DATABASE}export async function b(tx: Tx): Promise<void> { await tx.update(a).set({}); }`,
  },
  {
    rule: 'offscreen-server/mistakes',
    code: `${DATABASE}export async function b(tx: Tx): Promise<void> { await tx.delete(a).returning(); }`,
  },
  {
    rule: 'offscreen-server/mistakes',
    code: `${DATABASE}export async function b(tx: Tx): Promise<void> { await tx.update(a).set({}).returning(); }`,
  },
  {
    rule: 'offscreen-server/mistakes',
    code: `export async function a(): Promise<Response> { return await fetch('https://a.test'); }`,
  },
  {
    rule: 'offscreen-server/mistakes',
    code: `export async function a(): Promise<Response> { return await fetch('https://a.test', { method: 'POST' }); }`,
  },
  {
    rule: 'no-template-curly-in-string',
    code: "export const A = 'a ${b}';",
  },
  {
    rule: 'array-callback-return',
    code: 'export const A = [1].map((a) => { void a; });',
  },
  {
    rule: 'offscreen-server/ignored-result',
    code: 'export function a(b: string[]): void { b.map((c) => c); }',
  },
  {
    rule: 'offscreen/no-commented-code',
    code: '// const old = list.map((x) => x.length);\n// if (old.length > 0) { return old; }\nexport const A = 1;',
  },
  {
    rule: '@typescript-eslint/require-array-sort-compare',
    code: 'export const A = [10, 9].toSorted();',
  },
  {
    rule: 'unicorn/no-array-fill-with-reference-type',
    code: 'export const A = Array.from({ length: 2 }).fill({});',
  },
  {
    rule: 'unicorn/no-await-in-promise-methods',
    code: 'export async function a(b: Promise<void>): Promise<void> { await Promise.all([await b]); }',
  },
  {
    rule: 'sonarjs/slow-regex',
    code: 'export const A = /(a+)+$/;',
  },
  {
    rule: 'sonarjs/no-all-duplicated-branches',
    code: 'export function a(b: boolean): number { if (b) { return 1; } else { return 1; } }',
  },
])('in every server unit, $rule refuses $code', async ({ rule, code }) => {
  expect(await refusing(UNCONVERTED, code)).toContain(rule);
});

test.concurrent(
  'a write with a condition and a call with a deadline are accepted',
  async () => {
    const code = `${DATABASE}
export async function b(tx: Tx): Promise<void> {
  await tx.delete(a).where('1');
  await tx.update(a).set({}).where('1');
  await fetch('https://a.test', { signal: AbortSignal.timeout(1000) });
}
export async function send(url: string, request: Request, toInit: () => RequestInit): Promise<void> {
  await fetch(request);
  await fetch(url, toInit());
}
export function forget(db: Map<string, string>): boolean {
  return db.delete('key');
}`;

    expect(await refusing(UNCONVERTED, code)).toStrictEqual([]);
  },
);

test.concurrent('a rule of form cannot be disabled in a file', async () => {
  const code = `// eslint-disable-next-line offscreen-server/named-function -- shorter
export const a = (): number => 1;`;

  expect(await refusing(SERVICE, code)).toContain(
    '@eslint-community/eslint-comments/no-restricted-disable',
  );
});

test.concurrent('no comment changes the lint of a file', async () => {
  const code = `/* eslint offscreen-server/named-function: off -- shorter */
export const a = (): number => 1;`;

  expect(await refusing(SERVICE, code)).toContain(
    '@eslint-community/eslint-comments/no-use',
  );
});

test.concurrent(
  'a unit that is not converted yet keeps the lint it had',
  async () => {
    expect(
      await refusing(UNCONVERTED, 'export const A = (): number => 1;'),
    ).toStrictEqual([]);
  },
);
