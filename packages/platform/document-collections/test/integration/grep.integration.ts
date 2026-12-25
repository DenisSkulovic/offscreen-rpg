// Grep over a committed edition with PostgreSQL's narrowing and the real matching thread.
// Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import {
  commit,
  create,
  newCollection,
  refOf,
  useDatabase,
} from '../fixtures/collections.js';
import { runGrep } from '../fixtures/grep.js';
import {
  isPgNarrowable,
  toCandidateSql,
} from '../../src/reading/grep/dialect.rules.js';
import { extractLines } from '../../src/lines/lines.rules.js';

const store = useDatabase();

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

/** The first edition of a new collection that holds these bodies. */
async function editionOf(bodies: Record<string, string>) {
  const id = await newCollection(store.db);
  const made = await commit(
    store.db,
    id,
    Object.entries(bodies).map(([path, body]) => create(path, body)),
  );
  return { ref: refOf(id, 1), made };
}

// ---------------------------------------------------------------- narrowing never misses

/** Deterministic PRNG (mulberry32). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d_2b_79_f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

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

test('DC-54 a grep under a path takes its folder or its one file, and no neighbour that begins alike', async () => {
  const { ref } = await editionOf({
    'a/one.md': 'foo',
    'a/b/two.md': 'foo',
    'ab/three.md': 'foo',
    'a.md': 'foo',
  });
  for (const [path, paths] of [
    ['a', ['a/b/two.md', 'a/one.md']],
    ['a/one.md', ['a/one.md']],
    ['a/on', []],
  ] as const) {
    const { results } = await runGrep(store.db, ref, { pattern: 'foo', path });
    assert.deepEqual(
      results.map((r) => r.path),
      paths,
      path,
    );
  }
});

test('DC-45 DC-54 a match carries its document, its version, and its place in the line and in the text around it', async () => {
  const { ref, made } = await editionOf({
    'a.md': 'first\r\n🚀 the dragon\nlast',
  });
  const { results } = await runGrep(store.db, ref, {
    pattern: 'dragon',
    contextLines: 1,
  });
  const { documentId, versionId } = made.at('a.md');
  assert.deepEqual(results, [
    {
      documentId,
      versionId,
      path: 'a.md',
      matches: [
        {
          line: 2,
          column: 7,
          text: '🚀 the dragon',
          before: ['first\r'],
          after: ['last'],
        },
      ],
    },
  ]);
});

test('DC-58 an excluded document is not matched and takes nothing from the match limit', async () => {
  const { ref, made } = await editionOf({
    'a.md': 'foo\nfoo',
    'b.md': 'foo\nfoo',
    'c.md': 'foo',
  });
  const { results } = await runGrep(store.db, ref, {
    pattern: 'foo',
    maxTotalMatches: 3,
    maskedDocumentIds: new Set([made.at('a.md').documentId]),
  });
  assert.deepEqual(
    results.map((r) => [r.path, r.matches.length]),
    [
      ['b.md', 2],
      ['c.md', 1],
    ],
  );
});

test('property: PostgreSQL narrowing never misses a JavaScript match over the accepted dialect', async () => {
  const random = prng(0x5_ee_d1);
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
    const { rows } = await store.db.execute<{ pattern: number; body: number }>(
      sql`
  SELECT
    pattern.place::int - 1 AS pattern,
    body.place::int - 1 AS body
  FROM
    unnest(${sql.param(predicates.map((p) => p.source))}::text[]) WITH ORDINALITY AS pattern (source, place)
    INNER JOIN unnest(${sql.param(bodies)}::text[]) WITH ORDINALITY AS body (text, place) ON body.text ${sql.raw(caseSensitive ? '~' : '~*')} pattern.source
`,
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
