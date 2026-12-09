// WVW-02 native gate RET-Q1: the edition provider's grep against Mastra's real local grep.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  FileNotFoundError,
  UnsupportedGrepPatternError,
} from '@mastra/core/workspace';
import type { Db } from '@offscreen/db';
import { GrepIncompleteError, extractLines } from '../../src/index.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  assertSameView,
  authorizeProbe,
  byPathC,
  commit,
  commitMany,
  create,
  mastraWorkspace,
  newCollection,
  prng,
  providerFs,
  providerView,
  refOf,
  refusingAuthorize,
  runGrep,
} from '../fixtures/search.js';

let ids: Map<string, string>;
let collectionId: string;
let edition: number;
let fx: CollectionsFixture;
let db: Db;
before(async () => {
  fx = await provision();
  db = fx.runtime;
  collectionId = await newCollection(db, 'q1-corpus');
  const result = await commit(
    db,
    collectionId,
    [...CORPUS].map(([p, b]) => create(p, b)),
  );
  edition = result.edition;
  ids = new Map(result.changed.map((c) => [c.path, c.documentId]));
});
after(async () => {
  await fx?.cleanup();
});

// A corpus of awkward text: BOM, CRLF, astral characters, empty, blank lines, many matches,
// anchors on later lines, case folding of non-ASCII letters.
const MANY = Array.from({ length: 30 }, (_, i) => `foo ${i}`).join('\n');
const CORPUS = new Map<string, string>([
  [
    'a/one.md',
    '﻿foo 🚀 foo\r\nbar foo\n\nfoo$\n🚀 end foo\r\n  indented\nlast foo',
  ],
  ['a/two.md', 'foo'],
  ['b/empty.md', ''],
  ['b/blank.md', 'x\n\n\nfoo\n'],
  ['b/later.md', 'first line\nsecond foo line\nthird\nfoo\nlast foo foo\n'],
  ['c/astral.md', '🚀\n🚀🚀\na🚀b\n𝒳 y 𝒳\nplain\n'],
  [
    'c/unicode.md',
    'Straße STRASSE İstanbul ıi É é ÉCOLE\nÄpfel äpfel ǅ\nKelvin K k',
  ],
  ['c/many.md', MANY],
  ['top.md', 'foo bar\nBAR foo\n^foo\nfoo.\n'],
]);

const PATTERNS = [
  'foo',
  '^foo',
  'foo$',
  'o+',
  '^$',
  '^',
  '$',
  'x*',
  '🚀',
  '^ *in',
  'FOO',
  'foo|bar',
  '(foo|bar) ',
  'fo{1,2}',
  '[^f]oo',
  '[a-c]+r',
  'b?ar',
  '^..$',
  '^.$',
  '^....$',
  '.',
  'a.b',
  'é',
  'É',
  'strasse',
  'ǅ',
  'k',
  'foo\\$',
  '\\^foo',
  'foo\\.',
];

test('RET-Q1 identical line, UTF-16 column, text, context and per-file maximum to Mastra local grep', async () => {
  const mastra = await mastraWorkspace(CORPUS);
  try {
    const fs = providerFs(db, refOf(collectionId, edition));
    let cases = 0;
    for (const pattern of PATTERNS) {
      for (const caseSensitive of [true, false]) {
        for (const contextLines of [0, 2]) {
          for (const maxCount of [undefined, 2]) {
            const label = `/${pattern}/ ci=${!caseSensitive} ctx=${contextLines} max=${maxCount}`;
            const expected = await mastra.grep({
              pattern,
              caseSensitive,
              contextLines,
              maxCount,
            });
            const results = await fs.grep!({
              pattern,
              path: '.',
              caseSensitive,
              includeHidden: false,
              contextLines,
              ...(maxCount === undefined ? {} : { maxCountPerFile: maxCount }),
              maxTotalMatches: 1000,
            });
            assertSameView(providerView(results), expected.view, label);
            cases += 1;
          }
        }
      }
    }
    assert.equal(cases, PATTERNS.length * 8);
  } finally {
    await mastra.cleanup();
  }
});

test('RET-Q1 ^ and $ match on lines other than the first, with BOM and CRLF kept in the line', async () => {
  const fs = providerFs(db, refOf(collectionId, edition));
  const at = async (pattern: string) =>
    (
      await fs.grep!({
        pattern,
        path: '/b/later.md',
        caseSensitive: true,
        includeHidden: false,
      })
    )[0]?.matches.map((m) => [m.line, m.column]);
  assert.deepEqual(await at('^foo$'), [[4, 0]]);
  assert.deepEqual(await at('^second'), [[2, 0]]);
  assert.deepEqual(await at('foo$'), [
    [4, 0],
    [5, 9],
  ]);
  // `$` does not match before the kept \r; the BOM shifts the column of line 1.
  assert.equal(
    (
      await fs.grep!({
        pattern: 'foo$',
        path: '/a/one.md',
        caseSensitive: true,
        includeHidden: false,
      })
    )[0]?.matches.some((m) => m.line === 1),
    false,
  );
  const first = (
    await fs.grep!({
      pattern: 'foo',
      path: '/a/one.md',
      caseSensitive: true,
      includeHidden: false,
    })
  )[0]?.matches[0];
  assert.deepEqual([first?.line, first?.column], [1, 1]);
  assert.equal(first?.text.endsWith('\r'), true);
  const ends = await fs.grep!({
    pattern: 'foo$',
    path: '/a/one.md',
    caseSensitive: true,
    includeHidden: false,
  });
  assert.deepEqual(
    ends[0]?.matches.map((m) => [m.line, m.column]),
    [
      [2, 4],
      [7, 5],
    ],
  );
});

test('RET-Q1 astral and non-ASCII case-insensitive patterns are never narrowed away', async () => {
  const fs = providerFs(db, refOf(collectionId, edition));
  const grep = (pattern: string, caseSensitive = true) =>
    fs.grep!({ pattern, path: '/c', caseSensitive, includeHidden: false });
  // `.` counts UTF-16 units without the u flag: a lone emoji line is two of them.
  const emoji = await grep('^..$');
  assert.deepEqual(
    emoji.map((r) => [r.path, r.matches.map((m) => m.line)]),
    [['astral.md', [1]]],
  );
  assert.equal((await grep('^.$')).length, 0);
  const negated = await grep('^[^x]$');
  assert.deepEqual(
    negated.map((r) => r.path),
    [],
  );
  const viaNegated = await grep('^[^x][^x]$');
  assert.deepEqual(
    viaNegated.map((r) => [r.path, r.matches.map((m) => m.line)]),
    [['astral.md', [1]]],
  );
  // non-ASCII case-insensitive: JS decides; the provider must not narrow it away.
  const e = await grep('é', false);
  const want = extractLines(
    CORPUS.get('c/unicode.md') as string,
    /é/gi,
  ).matches;
  assert.ok(want.length >= 1);
  assert.deepEqual(
    e.map((r) => [r.path, r.matches.map((m) => [m.line, m.column])]),
    [['unicode.md', want.map((m) => [m.line, m.column])]],
  );
});

test('RET-Q1 total maximum equals Mastra at its 1000-match cap; a caller cap is not incomplete', async () => {
  const id = await newCollection(db, 'q1-cap');
  const lines = Array.from({ length: 1500 }, (_, i) => `line ${i}`).join('\n');
  const e = (await commit(db, id, [create('cap.md', lines)])).edition;
  const mastra = await mastraWorkspace(new Map([['cap.md', lines]]));
  try {
    const expected = await mastra.grep({
      pattern: 'line',
      caseSensitive: true,
    });
    const results = await providerFs(db, refOf(id, e)).grep!({
      pattern: 'line',
      path: '.',
      caseSensitive: true,
      includeHidden: false,
      maxTotalMatches: 1000,
    });
    assertSameView(providerView(results), expected.view, 'cap');
    assert.equal(results[0]?.matches.length, 1000);
    const direct = await runGrep(db, refOf(id, e), {
      pattern: 'line',
      path: '',
      caseSensitive: true,
      maxTotalMatches: 7,
    });
    assert.equal(direct.results[0]?.matches.length, 7);
    assert.equal(direct.incomplete, undefined);
  } finally {
    await mastra.cleanup();
  }
});

test('RET-Q1 total maximum across files is the C-order prefix and per-file maxima agree with Mastra', async () => {
  const ref = refOf(collectionId, edition);
  const order = [...CORPUS].sort((a, b) => byPathC(a[0], b[0]));
  for (const total of [1, 2, 5, 9, 40]) {
    const direct = await runGrep(db, ref, {
      pattern: 'foo',
      path: '',
      caseSensitive: true,
      maxTotalMatches: total,
      maxCountPerFile: 3,
    });
    const expected: [string, number[]][] = [];
    let remaining = total;
    for (const [p, body] of order) {
      if (remaining <= 0) {
        break;
      }
      const found = extractLines(body, /foo/g, {
        maxCountPerFile: Math.min(3, remaining),
      }).matches;
      if (found.length > 0) {
        expected.push([p, found.map((m) => m.line)]);
      }
      remaining -= found.length;
    }
    assert.deepEqual(
      direct.results.map((r) => [r.path, r.matches.map((m) => m.line)]),
      expected,
      `total ${total}`,
    );
    assert.equal(direct.incomplete, undefined);
  }
});

test('RET-Q1 path-scoped grep (directory and file root) agrees with Mastra and never reaches outside', async () => {
  const mastra = await mastraWorkspace(CORPUS);
  try {
    const fs = providerFs(db, refOf(collectionId, edition));
    const dir = await fs.grep!({
      pattern: 'foo',
      path: '/a',
      caseSensitive: true,
      includeHidden: false,
    });
    const expected = await mastra.grep({
      pattern: 'foo',
      path: 'a',
      caseSensitive: true,
    });
    assertSameView(providerView(dir, 'a/'), expected.view, 'dir');
    // a sibling prefix is not under the directory
    const near = await fs.grep!({
      pattern: 'foo',
      path: '/c/many',
      caseSensitive: true,
      includeHidden: false,
    });
    assert.deepEqual(near, []);
    const file = await fs.grep!({
      pattern: 'foo',
      path: '/a/two.md',
      caseSensitive: true,
      includeHidden: false,
    });
    assert.deepEqual(
      file.map((r) => [r.path, r.matches.length]),
      [['two.md', 1]],
    );
  } finally {
    await mastra.cleanup();
  }
});

test('RET-Q1 masked documents are absent from results and counts', async () => {
  const ref = refOf(collectionId, edition);
  const masked = new Set([
    ids.get('a/one.md') as string,
    ids.get('top.md') as string,
  ]);
  const visible = new Map(
    [...CORPUS].filter(([p]) => p !== 'a/one.md' && p !== 'top.md'),
  );
  const mastra = await mastraWorkspace(visible);
  try {
    const expected = await mastra.grep({
      pattern: 'foo',
      caseSensitive: true,
      contextLines: 1,
    });
    const direct = await runGrep(db, ref, {
      pattern: 'foo',
      path: '',
      caseSensitive: true,
      contextLines: 1,
      maskedDocumentIds: masked,
    });
    assertSameView(providerView(direct.results), expected.view, 'masked');
    // The cap fills from unmasked documents only: masked matches take no budget.
    const capped = await runGrep(db, ref, {
      pattern: 'foo',
      path: '',
      caseSensitive: true,
      maxTotalMatches: 4,
      maskedDocumentIds: masked,
    });
    assert.equal(
      capped.results.reduce((n, r) => n + r.matches.length, 0),
      4,
    );
    assert.equal(
      capped.results.some((r) => r.path === 'a/one.md' || r.path === 'top.md'),
      false,
    );
    // Masking a document the pattern would hit via the un-narrowable path is also respected.
    const dot = await runGrep(db, ref, {
      pattern: '^..$',
      path: '',
      caseSensitive: true,
      maskedDocumentIds: new Set([ids.get('c/astral.md') as string]),
    });
    assert.deepEqual(dot.results, []);
  } finally {
    await mastra.cleanup();
  }
});

test('RET-Q1 an upper-case masked UUID is excluded from grep; a non-UUID mask is an explicit error', async () => {
  const ref = refOf(collectionId, edition);
  const id = ids.get('a/one.md') as string;
  const base = { pattern: 'foo', path: '', caseSensitive: true } as const;
  const all = await runGrep(db, ref, base);
  assert.ok(all.results.some((r) => r.path === 'a/one.md'));
  for (const variant of [id.toUpperCase(), id]) {
    const out = await runGrep(db, ref, {
      ...base,
      maskedDocumentIds: new Set([variant]),
    });
    assert.equal(
      out.results.some((r) => r.path === 'a/one.md'),
      false,
      variant,
    );
    assert.equal(out.results.length, all.results.length - 1);
  }
  await assert.rejects(
    runGrep(db, ref, { ...base, maskedDocumentIds: new Set(['nope']) }),
    /invalid-masked-id/,
  );
  await assert.rejects(
    runGrep(db, ref, { pattern: 'a\0b', path: '', caseSensitive: true }),
    /NUL|unsupported|pattern/i,
  );
});

test('RET-Q1 authorize(tx) runs once, first, before any data read; a refusal yields and counts nothing', async () => {
  const ref = refOf(collectionId, edition);
  const probe = authorizeProbe();
  const fs = providerFs(db, ref, probe.authorize);
  const found = await fs.grep!({
    pattern: 'foo',
    path: '.',
    caseSensitive: true,
    includeHidden: false,
  });
  assert.ok(found.length > 0);
  assert.equal(probe.calls, 1);
  await runGrep(
    db,
    ref,
    { pattern: 'foo', path: '', caseSensitive: true },
    probe.authorize,
  );
  assert.equal(probe.calls, 2);

  // Cluster statistics (flushed after idle) show a refused read touches no data table at all,
  // while an authorized one does (positive control).
  const scans = async () => {
    await new Promise((r) => setTimeout(r, 1600));
    await db.execute(sql`select pg_stat_force_next_flush()`);
    await new Promise((r) => setTimeout(r, 200));
    const { rows } = await db.execute<{ n: string }>(
      sql`select coalesce(sum(coalesce(seq_scan,0) + coalesce(idx_scan,0)),0) as n from pg_stat_user_tables
          where relname in ('collection_document_version','collection_content','collection_search_text','collection_search_chunk','collection_edition')`,
    );
    return Number(rows[0]?.n);
  };
  const base = await scans();
  const refusing = providerFs(db, ref, refusingAuthorize);
  await assert.rejects(
    refusing.grep!({
      pattern: 'foo',
      path: '.',
      caseSensitive: true,
      includeHidden: false,
    }),
    /not authorized/,
  );
  await assert.rejects(
    runGrep(
      db,
      ref,
      { pattern: 'foo', path: '', caseSensitive: true },
      refusingAuthorize,
    ),
    /not authorized/,
  );
  // authorize also precedes the edition lookup: a refused read of a missing edition is a refusal.
  await assert.rejects(
    providerFs(db, refOf(collectionId, edition + 50), refusingAuthorize).grep!({
      pattern: 'foo',
      path: '.',
      caseSensitive: true,
      includeHidden: false,
    }),
    /not authorized/,
  );
  const afterRefused = await scans();
  assert.equal(afterRefused, base, 'a refused grep read nothing');
  await fs.grep!({
    pattern: 'foo',
    path: '.',
    caseSensitive: true,
    includeHidden: false,
  });
  assert.ok(
    (await scans()) > afterRefused,
    'positive control: an authorized grep is visible in the statistics',
  );
});

test('RET-Q1 a nonexistent or future edition is FileNotFoundError, never current content', async () => {
  const id = await newCollection(db, 'q1-editions');
  const e1 = (await commit(db, id, [create('d.md', 'old secret')])).edition;
  const ids1 = (await commit(db, id, [create('e.md', 'future-only')])).edition;
  assert.equal(ids1, e1 + 1);
  const head = ids1;
  for (const edition of [head + 1, head + 100, 0 - 1, 9_999_999]) {
    await assert.rejects(
      providerFs(db, refOf(id, edition)).grep!({
        pattern: '.',
        path: '.',
        caseSensitive: true,
        includeHidden: false,
      }),
      (error: unknown) => error instanceof FileNotFoundError,
      `edition ${edition}`,
    );
  }
  // Editions are exact: edition e1 has no e.md, head has both.
  const old = await providerFs(db, refOf(id, e1)).grep!({
    pattern: 'future|secret',
    path: '.',
    caseSensitive: true,
    includeHidden: false,
  });
  assert.deepEqual(
    old.map((r) => r.path),
    ['d.md'],
  );
  // A collection that does not exist is not available either.
  await assert.rejects(
    providerFs(db, refOf('00000000-0000-4000-8000-000000000000', 1)).grep!({
      pattern: 'x',
      path: '.',
      caseSensitive: true,
      includeHidden: false,
    }),
    (error: unknown) => error instanceof FileNotFoundError,
  );
});

test('RET-Q1 scan-byte bound: deterministic identical prefix, incomplete reason and GrepIncompleteError', async () => {
  const id = await newCollection(db, 'q1-bound');
  const docs = Array.from({ length: 12 }, (_, i) => ({
    path: `d/${String(i).padStart(2, '0')}.md`,
    body: `foo ${'x'.repeat(90)} ${i}`,
  }));
  const e = (
    await commit(
      db,
      id,
      docs.map((d) => create(d.path, d.body)),
    )
  ).edition;
  const ref = refOf(id, e);
  const bytes = Buffer.byteLength(docs[0]!.body);
  const limit = bytes * 5 + 3;
  const runs = [];
  for (let i = 0; i < 4; i++) {
    runs.push(
      await runGrep(db, ref, {
        pattern: 'foo',
        path: '',
        caseSensitive: true,
        pageSize: 3,
        limits: { maxScanBytes: limit, statementTimeoutMs: 10_000 },
      }),
    );
  }
  for (const run of runs) {
    assert.equal(run.incomplete, 'scan-bytes');
    assert.deepEqual(
      run.results.map((r) => r.path),
      docs.slice(0, 5).map((d) => d.path),
    );
  }
  assert.deepEqual(runs[0], runs[3]);
  // The Mastra-facing grep refuses rather than return a silent prefix.
  const fs = providerFs(db, ref, undefined, {
    maxScanBytes: limit,
    statementTimeoutMs: 10_000,
  });
  await assert.rejects(
    fs.grep!({
      pattern: 'foo',
      path: '.',
      caseSensitive: true,
      includeHidden: false,
    }),
    (error: unknown) =>
      error instanceof GrepIncompleteError && error.reason === 'scan-bytes',
  );
  // Under the bound nothing is incomplete.
  const whole = await runGrep(db, ref, {
    pattern: 'foo',
    path: '',
    caseSensitive: true,
    limits: { maxScanBytes: bytes * 20, statementTimeoutMs: 10_000 },
  });
  assert.equal(whole.incomplete, undefined);
  assert.equal(whole.results.length, 12);
});

test('RET-Q1 statement-timeout bound: deterministic empty prefix on repeated calls and GrepIncompleteError', async () => {
  const id = await newCollection(db, 'q1-timeout');
  // A first-ordered ~6 MiB body that an un-narrowable pattern must detoast and ship.
  const big = Array.from(
    { length: 60_000 },
    (_, i) => `row ${i} ${'y'.repeat(80)}`,
  ).join('\n');
  const e = (
    await commit(db, id, [create('a-big.md', big), create('b-small.md', 'foo')])
  ).edition;
  const ref = refOf(id, e);
  const outcomes = [];
  for (let i = 0; i < 3; i++) {
    outcomes.push(
      await runGrep(db, ref, {
        pattern: '.',
        path: '',
        caseSensitive: true,
        maxTotalMatches: 5,
        limits: { statementTimeoutMs: 1 },
      }),
    );
  }
  for (const outcome of outcomes) {
    assert.equal(outcome.incomplete, 'statement-timeout');
    assert.deepEqual(outcome.results, []);
  }
  await assert.rejects(
    providerFs(db, ref, undefined, { statementTimeoutMs: 1 }).grep!({
      pattern: '.',
      path: '.',
      caseSensitive: true,
      includeHidden: false,
    }),
    (error: unknown) =>
      error instanceof GrepIncompleteError &&
      error.reason === 'statement-timeout',
  );
});

test('RET-Q1 patterns outside the dialect are refused, not widened', async () => {
  const fs = providerFs(db, refOf(collectionId, edition));
  for (const pattern of [
    '\\w+',
    '(?=foo)',
    '(foo)\\1',
    '(?i)foo',
    'a{,2}',
    'a*?',
    'x{300}',
    '[\\d]',
    '[[:alpha:]]',
  ]) {
    await assert.rejects(
      fs.grep!({
        pattern,
        path: '.',
        caseSensitive: true,
        includeHidden: false,
      }),
      (error: unknown) => error instanceof UnsupportedGrepPatternError,
      pattern,
    );
  }
});

// ---------------------------------------------------------------- narrowing never misses

const ALPHABET = [
  'a',
  'b',
  'A',
  'B',
  'c',
  ' ',
  '1',
  'é',
  'É',
  'ß',
  'ſ',
  'K',
  'İ',
  'ı',
  'ǅ',
  '🚀',
  '𝒳',
  '.',
  '*',
  '$',
  '^',
  '(',
  '\\',
  '-',
  '\r',
];

function generateBody(random: () => number): string {
  const lines = Math.floor(random() * 8);
  const out: string[] = [];
  for (let l = 0; l < lines; l++) {
    const len = Math.floor(random() * 9);
    let line = '';
    for (let i = 0; i < len; i++) {
      line += ALPHABET[Math.floor(random() * ALPHABET.length)];
    }
    out.push(line);
  }
  return out.join(random() < 0.3 ? '\r\n' : '\n');
}

const LITERALS = [
  'a',
  'b',
  'A',
  'c',
  'é',
  'É',
  'ß',
  'k',
  'i',
  's',
  '🚀',
  '1',
  ' ',
  'ǅ',
  '\\.',
  '\\*',
  '\\(',
  '\\$',
  '\\^',
  '\\|',
  '\\\\',
  '\\-',
  '-',
];

function generatePattern(random: () => number, depth = 0): string {
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(random() * items.length)] as T;
  const atom = (): string => {
    const r = random();
    if (r < 0.45) {
      return pick(LITERALS);
    }
    if (r < 0.58) {
      return '.';
    }
    if (r < 0.7) {
      return pick([
        '[ab]',
        '[^a]',
        '[a-c]',
        '[^a-c]',
        '[é1]',
        '[^é]',
        '[.]',
        '[*]',
        '[ ß]',
        '[🚀a]',
      ]);
    }
    if (r < 0.8 && depth < 2) {
      return `(${generatePattern(random, depth + 1)})`;
    }
    return pick(LITERALS);
  };
  const piece = (): string => {
    const a = atom();
    const r = random();
    if (r < 0.15) {
      return `${a}*`;
    }
    if (r < 0.28) {
      return `${a}+`;
    }
    if (r < 0.4) {
      return `${a}?`;
    }
    if (r < 0.46) {
      return `${a}{1,2}`;
    }
    if (r < 0.5) {
      return `${a}{2}`;
    }
    if (r < 0.53) {
      return `${a}{0,1}`;
    }
    return a;
  };
  const branch = (): string => {
    let out = '';
    if (random() < 0.15) {
      out += '^';
    }
    const n = 1 + Math.floor(random() * 3);
    for (let i = 0; i < n; i++) {
      out += piece();
    }
    if (random() < 0.15) {
      out += '$';
    }
    return out;
  };
  const alternatives = random() < 0.2 ? 2 : 1;
  return Array.from({ length: alternatives }, branch).join('|');
}

test('RET-Q1 property: PostgreSQL narrowing never misses a JavaScript match over the accepted dialect', async () => {
  const random = prng(0x5eed1);
  const pcid = await newCollection(db, 'q1-property');
  const docs = Array.from({ length: 70 }, (_, i) => ({
    path: `p/${String(i).padStart(3, '0')}.md`,
    body: generateBody(random),
  }));
  // Fixed adversarial documents on top of the random ones.
  docs.push(
    { path: 'p/z-astral.md', body: '🚀\n𝒳𝒳\n🚀a\r\nbb' },
    {
      path: 'p/z-fold.md',
      body: 'Straße\nSTRASSE\nİ ı I i\nK k ſ s\nÉ é\nǅ ǆ Ǆ',
    },
    { path: 'p/z-anchors.md', body: 'a\nb\n\nab\na b\n\r\n^a\na$' },
  );
  const e = (
    await commit(
      db,
      pcid,
      docs.map((d) => create(d.path, d.body)),
    )
  ).edition;
  const ref = refOf(pcid, e);
  const ordered = [...docs].sort((a, b) => byPathC(a.path, b.path));

  let accepted = 0;
  let refused = 0;
  const classes = new Map<string, number>();
  const seen = new Set<string>();
  for (let n = 0; n < 700; n++) {
    const pattern = generatePattern(random);
    for (const caseSensitive of [true, false]) {
      const key = `${caseSensitive}:${pattern}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      let actual;
      try {
        actual = await runGrep(db, ref, { pattern, path: '', caseSensitive });
      } catch (error) {
        if (error instanceof UnsupportedGrepPatternError) {
          refused += 1;
          continue;
        }
        assert.fail(
          `pattern /${pattern}/ ci=${!caseSensitive} raised ${String(error)}`,
        );
      }
      accepted += 1;
      const regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
      const expected = ordered
        .map((d) => ({
          path: d.path,
          matches: extractLines(d.body, regex).matches,
        }))
        .filter((r) => r.matches.length > 0);
      assert.deepEqual(
        actual.results,
        expected,
        `pattern /${pattern}/ ci=${!caseSensitive}`,
      );
      assert.equal(actual.incomplete, undefined);
      for (const feature of [
        '.',
        '*',
        '+',
        '?',
        '{',
        '[^',
        '[',
        '^',
        '$',
        '|',
        '(',
      ]) {
        if (pattern.includes(feature)) {
          classes.set(feature, (classes.get(feature) ?? 0) + 1);
        }
      }
      if (expected.length > 0) {
        classes.set('with-matches', (classes.get('with-matches') ?? 0) + 1);
      }
    }
  }
  console.log(
    `RET-Q1 property: ${accepted} accepted pattern runs, ${refused} refused; documents ${docs.length}; feature coverage ${JSON.stringify(Object.fromEntries(classes))}`,
  );
  assert.ok(accepted > 600, `only ${accepted} accepted`);
  assert.ok((classes.get('with-matches') ?? 0) > 150);
});

test('RET-Q1 each dialect feature, hand-written, against pure JavaScript over every document', async () => {
  const ref = refOf(collectionId, edition);
  const ordered = [...CORPUS].sort((a, b) => byPathC(a[0], b[0]));
  const features = [
    'foo',
    '.',
    'f.o',
    'fo*',
    'fo+',
    'fo?',
    'o{2}',
    'o{1,2}',
    '[fb]oo',
    '[^f]oo',
    '[a-z]+',
    '^f',
    'r$',
    'a|o',
    '(fo|ba)',
    '(f|b)(o|a)',
    'FOO',
    'É',
    'ß',
    'k',
    'İ',
  ];
  for (const pattern of features) {
    for (const caseSensitive of [true, false]) {
      const actual = await runGrep(db, ref, {
        pattern,
        path: '',
        caseSensitive,
      });
      const regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
      const expected = ordered
        .map(([p, body]) => ({
          path: p,
          matches: extractLines(body, regex).matches,
        }))
        .filter((r) => r.matches.length > 0);
      assert.deepEqual(
        actual.results,
        expected,
        `/${pattern}/ ci=${!caseSensitive}`,
      );
    }
  }
});

test('RET-Q1 bulk equivalence on a generated multi-directory corpus, with masking', async () => {
  const random = prng(77);
  const words = [
    'harbor',
    'cedar',
    'moss',
    'castle',
    'Mara',
    'lantern',
    'wind',
    'river',
    'ünï',
    '🚀',
  ];
  const docs = new Map<string, string>();
  for (let i = 0; i < 150; i++) {
    const lines = Array.from({ length: 1 + Math.floor(random() * 12) }, () =>
      Array.from(
        { length: 1 + Math.floor(random() * 7) },
        () => words[Math.floor(random() * words.length)],
      ).join(' '),
    );
    docs.set(
      `g${i % 5}/s${i % 3}/doc-${String(i).padStart(3, '0')}.md`,
      lines.join(random() < 0.2 ? '\r\n' : '\n'),
    );
  }
  const id = await newCollection(db, 'q1-bulk');
  const idMap = await commitMany(
    db,
    id,
    [...docs].map(([path, body]) => ({ path, body })),
  );
  const e = Math.ceil(docs.size / 200);
  const ref = refOf(id, e);
  const masked = new Set(
    [...docs.keys()]
      .filter((_, i) => i % 7 === 0)
      .map((p) => idMap.get(p) as string),
  );
  const visible = new Map(
    [...docs].filter(([p]) => !masked.has(idMap.get(p) as string)),
  );
  const mastra = await mastraWorkspace(visible);
  try {
    for (const [pattern, ci] of [
      ['harbor', false],
      ['^Mara', false],
      ['wind$', true],
      ['(castle|lantern) r', false],
      ['ünï', true],
      ['^🚀', false],
    ] as const) {
      const expected = await mastra.grep({
        pattern,
        caseSensitive: !ci,
        contextLines: 1,
      });
      const direct = await runGrep(db, ref, {
        pattern,
        path: '',
        caseSensitive: !ci,
        contextLines: 1,
        maskedDocumentIds: masked,
        pageSize: 17,
        maxTotalMatches: 1000,
      });
      assertSameView(
        providerView(direct.results),
        expected.view,
        `bulk /${pattern}/`,
      );
      assert.equal(direct.incomplete, undefined);
    }
  } finally {
    await mastra.cleanup();
  }
});
