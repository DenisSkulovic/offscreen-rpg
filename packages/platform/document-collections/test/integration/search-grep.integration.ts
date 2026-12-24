// WVW-02 native gate RET-Q1: the direct grep route (`grepEdition`, bounded worker matcher, one
// deadline) against Mastra's real local grep.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import type { Db } from '@offscreen/db';
import type { EditionRef } from '../../src/index.js';

import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  assertSameView,
  commit,
  create,
  mastraWorkspace,
  newCollection,
  grepView,
  prng,
  refOf,
  runGrep,
} from '../fixtures/search.js';
import { must } from '../fixtures/must.js';
import { type GrepEditionOptions } from '../../src/reading/grep/grep-options.mapper.js';
import {
  isPgNarrowable,
  toCandidateSql,
} from '../../src/reading/grep/dialect.rules.js';
import { extractLines } from '../../src/lines/lines.rules.js';

let ids: Map<string, string>;
let collectionId: string;
let edition: number;
let fx: CollectionsFixture | undefined;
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

/** The direct route's matching documents, keyed by logical path. */
const grepResults = async (
  ref: EditionRef,
  options: Omit<GrepEditionOptions, 'deadlineAt' | 'matcher'>,
) => (await runGrep(db, ref, options)).results;

// A corpus of awkward text: BOM, CRLF, astral characters, empty, blank lines, many matches,
// anchors on later lines, case folding of non-ASCII letters.
const MANY = Array.from({ length: 30 }, (_, i) => `foo ${String(i)}`).join(
  '\n',
);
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

test('DC-54 path-scoped grep (directory and file root) agrees with Mastra and never reaches outside', async () => {
  const mastra = await mastraWorkspace(CORPUS);
  try {
    const grepRef = refOf(collectionId, edition);
    const dir = await grepResults(grepRef, {
      pattern: 'foo',
      path: 'a',
      caseSensitive: true,
    });
    const expected = await mastra.grep({
      pattern: 'foo',
      path: 'a',
      caseSensitive: true,
    });
    assertSameView(grepView(dir), expected.view, 'dir');
    // a sibling prefix is not under the directory
    const near = await grepResults(grepRef, {
      pattern: 'foo',
      path: 'c/many',
      caseSensitive: true,
    });
    assert.deepEqual(near, []);
    const file = await grepResults(grepRef, {
      pattern: 'foo',
      path: 'a/two.md',
      caseSensitive: true,
    });
    assert.deepEqual(
      file.map((r) => [r.path, r.matches.length]),
      [['a/two.md', 1]],
    );
  } finally {
    await mastra.cleanup();
  }
});

test('DC-58 masked documents are absent from results and counts', async () => {
  const ref = refOf(collectionId, edition);
  const masked = new Set([must(ids.get('a/one.md')), must(ids.get('top.md'))]);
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
    assertSameView(grepView(direct.results), expected.view, 'masked');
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
      maskedDocumentIds: new Set([must(ids.get('c/astral.md'))]),
    });
    assert.deepEqual(dot.results, []);
  } finally {
    await mastra.cleanup();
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
      line += String(ALPHABET[Math.floor(random() * ALPHABET.length)]);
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
  const pick = <T>(items: readonly T[]): T => {
    const index = Math.floor(random() * items.length);
    for (const [i, item] of items.entries()) {
      if (i === index) {
        return item;
      }
    }
    throw new Error('pick from an empty list');
  };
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

test('property: PostgreSQL narrowing never misses a JavaScript match over the accepted dialect', async () => {
  const random = prng(0x5eed1);
  const bodies = Array.from({ length: 70 }, () => generateBody(random));
  // Fixed adversarial bodies on top of the random ones.
  bodies.push(
    '🚀\n𝒳𝒳\n🚀a\r\nbb',
    'Straße\nSTRASSE\nİ ı I i\nK k ſ s\nÉ é\nǅ ǆ Ǆ',
    'a\nb\n\nab\na b\n\r\n^a\na$',
  );
  const patterns = new Set(
    Array.from({ length: 700 }, () => generatePattern(random)),
  );
  let narrowed = 0;
  let matching = 0;
  for (const caseSensitive of [true, false]) {
    const predicates = [...patterns].flatMap((pattern) => {
      try {
        const predicate = toCandidateSql(pattern, caseSensitive);
        // What JavaScript matches comes from the pattern itself, not from the code under test.
        const regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
        return isPgNarrowable(pattern, caseSensitive)
          ? [{ source: predicate.source, regex }]
          : [];
      } catch (error) {
        assert.ok(error instanceof UnsupportedGrepPatternError, pattern);
        return [];
      }
    });
    narrowed += predicates.length;
    // The predicate of `buildCandidateWhere`, for every pattern and body in one statement.
    const { rows } = await db.execute<{ pattern: number; body: number }>(
      sql`select p.n::int - 1 as pattern, b.n::int - 1 as body
          from unnest(${sql.param(predicates.map((p) => p.source))}::text[]) with ordinality p(source, n)
          join unnest(${sql.param(bodies)}::text[]) with ordinality b(text, n)
            on b.text ${sql.raw(caseSensitive ? '~' : '~*')} p.source`,
    );
    const kept = new Set(
      rows.map(({ pattern, body }) => `${String(pattern)}:${String(body)}`),
    );
    predicates.forEach(({ source, regex }, p) => {
      bodies.forEach((body, b) => {
        if (extractLines(body, regex).matches.length > 0) {
          matching += 1;
          assert.ok(
            kept.has(`${String(p)}:${String(b)}`),
            `/${source}/ ci=${String(!caseSensitive)} misses ${JSON.stringify(body)}`,
          );
        }
      });
    });
  }
  assert.ok(narrowed > 400, `only ${String(narrowed)} narrowed`);
  assert.ok(matching > 5000, `only ${String(matching)} matches`);
});
