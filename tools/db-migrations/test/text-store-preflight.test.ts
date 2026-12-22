// Unit test of the text store preflight (src/text-store-preflight.ts) against a fake database boundary:
// the transaction and its execute function. Provider-free; the real PostgreSQL run is the integration test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { BEFORE_CHECKS } from '../src/text-store-preflight-checks.js';
import { preflight, runPreflightCommand } from '../src/text-store-preflight.js';

type Row = Record<string, unknown>;

interface FakeOptions {
  readonly readOnly?: string;
  readonly legacyTables?: boolean;
  /** The count each BEFORE check returns, by position; default 0. */
  readonly counts?: readonly number[];
  /** Pages of the id listing; an empty page follows the last. */
  readonly pages?: readonly Row[][];
  readonly chains?: readonly Row[];
}

/** The preflight's own queries beside its numbered checks. */
const STATEMENTS = {
  show: /^show transaction_read_only$/i,
  exists: /to_regclass/i,
  page: /AS is_story/,
  chain: /^with recursive/,
};

const kindOf = (text: string) =>
  Object.entries(STATEMENTS).find(([, pattern]) =>
    pattern.test(text.trim()),
  )?.[0] ?? 'check';

/** The database as the preflight's own queries find it. */
function fake(options: FakeOptions = {}) {
  let pageIndex = 0;
  const {
    readOnly = 'on',
    legacyTables = false,
    counts = [],
    pages = [],
    chains,
  } = options;
  const { db, statements, queries } = scriptedDatabase([
    {
      statement: STATEMENTS.show,
      answer: [{ transaction_read_only: readOnly }],
    },
    {
      statement: STATEMENTS.exists,
      optional: readOnly !== 'on',
      answer: [{ found: legacyTables }],
    },
    {
      statement: STATEMENTS.page,
      optional: options.pages === undefined,
      answer: () => pages[pageIndex++] ?? [],
    },
    ...(chains === undefined
      ? []
      : [{ statement: STATEMENTS.chain, values: [SCOPE], answer: chains }]),
    ...BEFORE_CHECKS.map(([, query], index) => ({
      statement: query,
      times: 1,
      optional: options.counts === undefined,
      answer: [{ n: String(counts[index] ?? 0) }],
    })),
  ]);
  return {
    db,
    begins: () => statements.filter((s) => /^\s*begin\b/i.test(s.text)),
    queries: () => queries().map((s) => kindOf(s.text)),
  };
}

const SCOPE = '11111111-1111-1111-1111-111111111111';
const ids = [1, 2, 3, 4].map(
  (n) => `00000000-0000-0000-0000-00000000000${String(n)}`,
);
const digest = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const chainRow = (
  index: number,
  over: { text?: string; erased?: boolean; digestOf?: string } = {},
): Row => {
  const text = over.text ?? 'hello';
  return {
    target: ids[index],
    id: ids[index],
    digest: digest(over.digestOf ?? text),
    base_id: null,
    encoding: 'raw',
    payload: Buffer.from(text),
    erased_at: over.erased ? '2026-01-01T00:00:00Z' : null,
  };
};

test('every mode runs in a read only transaction', async () => {
  for (const mode of ['before', 'after'] as const) {
    const { db, begins } = fake();
    await preflight(db, mode);
    assert.equal(begins().length, 1);
    assert.match(begins()[0]?.text ?? '', /read only/i);
  }
});

test('a session that is not read only is refused before anything else runs', async () => {
  for (const mode of ['before', 'after'] as const) {
    const { db, queries } = fake({ readOnly: 'off' });
    await assert.rejects(preflight(db, mode), /not read only/);
    assert.deepEqual(queries(), ['show']);
  }
});

test('before: all counts zero is ok and every check is reported by name', async () => {
  const report = await preflight(fake({ legacyTables: true }).db, 'before');
  assert.equal(report.ok, true);
  assert.equal(report.lines.length, BEFORE_CHECKS.length);
  assert.deepEqual(
    report.lines,
    BEFORE_CHECKS.map(([name]) => `${name}: 0`),
  );
});

test('before: any single non-zero check turns the report not ok and shows its count', async () => {
  for (let index = 0; index < BEFORE_CHECKS.length; index += 1) {
    const counts = BEFORE_CHECKS.map((_, i) => (i === index ? 3 : 0));
    const report = await preflight(
      fake({ counts, legacyTables: true }).db,
      'before',
    );
    const name = BEFORE_CHECKS[index]?.[0] ?? '';
    assert.equal(report.ok, false, name);
    assert.ok(report.lines.includes(`${name}: 3`));
    assert.equal(report.lines.filter((l) => !l.endsWith(': 0')).length, 1);
  }
});

test('before: refuses a database whose legacy tables are gone, running no check', async () => {
  const { db, queries } = fake({ legacyTables: false });
  const report = await preflight(db, 'before');
  assert.equal(report.ok, false);
  assert.match(report.lines.join(), /use mode after/);
  assert.ok(queries().every((q) => q !== 'check'));
});

test('after: refuses a database that still has the legacy tables', async () => {
  const { db, queries } = fake({ legacyTables: true });
  const report = await preflight(db, 'after');
  assert.equal(report.ok, false);
  assert.match(report.lines.join(), /use mode before/);
  assert.ok(queries().every((q) => q === 'show' || q === 'exists'));
});

test('after: an empty store is ok with all counts zero', async () => {
  const report = await preflight(fake().db, 'after');
  assert.equal(report.ok, true);
  const zero = 'present 0, erased 0, missing 0, corrupt 0';
  assert.deepEqual(report.lines, [
    `story scopes: ${zero}`,
    `collection scopes: ${zero}`,
    `total: ${zero}`,
  ]);
});

const page = (rows: [number, boolean][]): Row[] =>
  rows.map(([index, isStory]) => ({
    scope_id: SCOPE,
    id: ids[index],
    is_story: isStory,
  }));

test('after: tallies present and erased texts per scope kind across pages', async () => {
  const report = await preflight(
    fake({
      pages: [page([[0, true]]), page([[1, false]])],
      chains: [chainRow(0), chainRow(1, { erased: true })],
    }).db,
    'after',
  );
  assert.equal(report.ok, true);
  assert.deepEqual(report.lines, [
    'story scopes: present 1, erased 0, missing 0, corrupt 0',
    'collection scopes: present 0, erased 1, missing 0, corrupt 0',
    'total: present 1, erased 1, missing 0, corrupt 0',
  ]);
});

test('after: a missing text makes the report not ok', async () => {
  const report = await preflight(
    fake({ pages: [page([[0, true]])], chains: [] }).db,
    'after',
  );
  assert.equal(report.ok, false);
  assert.equal(
    report.lines.at(-1),
    'total: present 0, erased 0, missing 1, corrupt 0',
  );
});

test('after: a text whose digest does not match is corrupt and not ok', async () => {
  const report = await preflight(
    fake({
      pages: [
        page([
          [0, true],
          [1, true],
        ]),
      ],
      chains: [chainRow(0), chainRow(1, { digestOf: 'other' })],
    }).db,
    'after',
  );
  assert.equal(report.ok, false);
  assert.equal(
    report.lines[0],
    'story scopes: present 1, erased 0, missing 0, corrupt 1',
  );
});

test('after: the output carries counts only, never an id, digest or text', async () => {
  const report = await preflight(
    fake({
      pages: [page([[0, true]])],
      chains: [chainRow(0, { text: 'secret' })],
    }).db,
    'after',
  );
  const output = report.lines.join('\n');
  assert.doesNotMatch(output, /secret|[0-9a-f]{8}-[0-9a-f]{4}|[0-9a-f]{40}/);
});

test('the command answers usage and code 2 for an unknown mode or a missing url, without connecting', async () => {
  for (const [mode, url] of [
    ['sideways', 'postgres://u:p@h/db'],
    [undefined, 'postgres://u:p@h/db'],
    ['before', undefined],
    ['after', ''],
  ] as const) {
    const result = await runPreflightCommand(mode, url, () =>
      assert.fail('nothing connects'),
    );
    assert.equal(result.code, 2);
    assert.match(result.stderr, /usage: TEXT_STORE_PREFLIGHT_URL/);
    assert.deepEqual(result.stdout, []);
  }
});

test('the command answers code 1 on a connection failure, never prints the url, and closes the pool', async () => {
  let closed = 0;
  const result = await runPreflightCommand(
    'before',
    'postgres://user:hunter2@127.0.0.1:1/db',
    () => ({
      db: scriptedDatabase([
        {
          statement: /./,
          answer: new Error(
            'connect ECONNREFUSED postgres://user:hunter2@127.0.0.1',
          ),
        },
      ]).db,
      close: () => {
        closed += 1;
        return Promise.resolve();
      },
    }),
  );
  assert.equal(result.code, 1);
  assert.match(result.stderr, /^failed: \w+$/);
  assert.deepEqual(result.stdout, []);
  assert.equal(closed, 1);
});

test('the command answers the report, then ok with code 0 or NOT ok with code 1', async () => {
  const run = (counts: readonly number[]) =>
    runPreflightCommand('before', 'postgres://u:p@h/db', () => ({
      db: fake({ legacyTables: true, counts }).db,
      close: () => Promise.resolve(),
    }));
  const clean = await run([]);
  assert.equal(clean.code, 0);
  assert.equal(clean.stdout.at(-1), 'result: ok');
  const stops = await run([1]);
  assert.equal(stops.code, 1);
  assert.equal(stops.stdout.at(-1), 'result: NOT ok');
});
