// Ranked and metadata search over PostgreSQL's own text search. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { beforeAll, describe, test } from 'vitest';
import { sql } from 'drizzle-orm';
import type { EditionRef, SearchItem } from '../../src/index.js';
import type { SearchInput } from '../../src/reading/search/search.types.js';
import { CHUNK_MAX_CP } from '../../src/texts/body.rules.js';
import {
  allow,
  change,
  commit,
  create,
  newCollection,
  refOf,
  services,
  useDatabase,
} from '../fixtures/collections.js';
import { runGrep } from '../fixtures/grep.js';
import { must } from '../fixtures/must.js';

const store = useDatabase();

describe('content search', () => {
  test('DC-50 the documents with more of the words come first, and one with none is not found', async () => {
    const { ref } = await editionOf({
      '1.md': 'gamma only',
      '2.md': 'alpha alpha alpha delta',
      '3.md': 'beta epsilon alpha',
      '4.md': 'alpha beta gamma',
      '5.md': 'nothing of it',
    });
    assert.deepEqual(await found(ref, 'alpha beta gamma'), [
      '4.md',
      '3.md',
      '2.md',
      '1.md',
    ]);
  });

  test('DC-50 DC-114 words at opposite ends of a long document find it, before one that holds one of them', async () => {
    const filler = 'Dust settles.\n'.repeat(800);
    const { ref } = await editionOf({
      'one.md': 'Mira Mira Mira',
      'far.md': `Mira walks in.\n${filler}She takes the sword.\n`,
    });
    const { items } = await search(ref, 'Mira sword');
    assert.deepEqual(pathsOf(items), ['far.md', 'one.md']);
    assert.partialDeepStrictEqual(items[0], {
      line: 1,
      excerpt: 'Mira walks in.',
    });
  });

  test.each([
    ['sword', 'Two swords hang there.'],
    ['МЕЧ', 'Он взял мечи.'],
    ['книг', 'Старые книги.'],
  ])(
    'DC-174 DC-114 the word %s finds a longer form of it',
    async (query, body) => {
      const { ref } = await editionOf({ 'a.md': `Title\n${body}` });
      const { items } = await search(ref, query);
      assert.partialDeepStrictEqual(items, [{ line: 2, excerpt: body }]);
    },
  );

  test('DC-172 DC-174 DC-175 a word of fewer than 3 characters finds only itself, and no character is an operator', async () => {
    const { ref } = await editionOf({
      'long.md': 'anvil ore',
      'short.md': 'an ox',
      'both.md': 'alpha beta',
      'one.md': 'alpha',
      'number.md': 'at 3.14 sharp',
    });
    assert.deepEqual(await found(ref, 'an'), ['short.md']);
    assert.deepEqual(await found(ref, '3.14'), ['number.md']);
    // Once a phrase, an exclusion, an alternative and the signs of PostgreSQL's own queries.
    for (const query of [
      'alpha -beta',
      '"beta alpha"',
      "alpha & !beta | (beta):* <-> \\ '",
    ]) {
      assert.deepEqual(await found(ref, query), ['both.md', 'one.md'], query);
    }
  });

  test('DC-177 a possessive in a query does not find every other one', async () => {
    const { ref } = await editionOf({
      'a.md': 'Mira waits.',
      'b.md': "it's only rain",
    });
    assert.deepEqual(await found(ref, "Mira's"), ['a.md']);
  });

  test('DC-178 DC-50 a number that follows a hyphen is found, and counts as one word', async () => {
    const { ref } = await editionOf({
      'date.md': 'Title\nseen 2024-03-05',
      'chapter.md': 'chapter-2',
      'plain.md': 'room 05 and 2',
      'both.md': '03 -05',
    });
    assert.deepEqual((await found(ref, '2')).sort(), [
      'chapter.md',
      'plain.md',
    ]);
    const { items } = await search(ref, '03');
    assert.deepEqual(pathsOf(items).sort(), ['both.md', 'date.md']);
    assert.partialDeepStrictEqual(
      items.find(({ path }) => path === 'date.md'),
      { line: 2 },
    );
    const [first] = (await search(ref, '2024 03 05')).items;
    assert.equal(first?.path, 'date.md');
    assert.equal(Math.floor(first.score ?? 0), 3);
  });

  test('DC-53 DC-88 a query of more than 32 different words is refused, and not cut', async () => {
    const { ref } = await editionOf({ 'a.md': 'word1' });
    const words = (n: number) =>
      Array.from({ length: n }, (_, i) => `word${String(i)}`).join(' ');
    assert.deepEqual(await found(ref, `${words(32)} word0`), ['a.md']);
    const refused = await services.search.searchDocuments(store.db, ref, {
      query: words(33),
      mode: 'content',
      limit: 10,
      authorize: allow,
    });
    assert.deepEqual(refused, {
      kind: 'invalid_query',
      reason: 'too_many_words',
    });
  });

  test('DC-39 DC-50 a better match in another collection is not returned and does not change the ranking', async () => {
    const { ref } = await editionOf({
      'one.md': 'Mara saw the lighthouse',
      'two.md': 'lighthouse Mara lighthouse Mara',
    });
    const before = await search(ref, 'Mara lighthouse');
    assert.deepEqual(pathsOf(before.items), ['two.md', 'one.md']);
    await editionOf({ 'other.md': 'Mara lighthouse '.repeat(20) });
    assert.deepEqual(await search(ref, 'Mara lighthouse'), before);
  });

  test('DC-52 DC-114 a hit shows its best line, whether or not its text is still indexed', async () => {
    const { id, ref, made } = await editionOf({
      'a.md': 'The hall.\n\nAn old lantern hangs here.\nDust.',
    });
    const excerpts = async () => {
      const { items } = await search(ref, 'lantern');
      return items.map(({ line, excerpt }) => ({ line, excerpt }));
    };
    const best = [{ line: 3, excerpt: 'An old lantern hangs here.' }];
    assert.deepEqual(await excerpts(), best);
    await commit(store.db, id, [change(made.at('a.md'), { body: 'Dark.' })]);
    assert.deepEqual(await excerpts(), best);
  });

  test('DC-114 the excerpt of a long document is of the piece that matched best', async () => {
    const filler = 'Dust settles.\n'.repeat(400);
    const { ref } = await editionOf({
      'late.md': `# Title\n${filler}\nAn old lantern.\n`,
      'one-line.md': `Once ${'dust '.repeat(1000)}lantern`,
    });
    const { items } = await search(ref, 'lantern');
    const shown = new Map(items.map((i) => [i.path, i]));
    assert.partialDeepStrictEqual(shown.get('late.md'), {
      line: 403,
      excerpt: 'An old lantern.',
    });
    // The line is longer than a piece, so its start is in another piece.
    const { line, excerpt } = must(shown.get('one-line.md'));
    assert.equal(line, 1);
    assert.equal(excerpt?.length, 200);
    assert.ok(excerpt.startsWith('dust '));
  });

  test('DC-50 pages through documents of equal score lose and repeat none', async () => {
    // In the byte order of the cursor, which is not the order of any language.
    const tied = ['A.md', 'B.md', 'Z/x.md', '_u.md', 'a.md', 'ab.md', 'é.md'];
    const { ref } = await editionOf({
      ...Object.fromEntries(
        [...tied].reverse().map((path) => [path, 'beacon light']),
      ),
      'zz-best.md': 'beacon beacon beacon light',
    });
    assert.deepEqual(await allPages(ref, 'beacon', { limit: 2 }), [
      'zz-best.md',
      ...tied,
    ]);
  });

  /** One passage exactly as long as a ranked unit, from its first word to its last. */
  const passage = (first: string, last: string) =>
    `${first} ${'filler '
      .repeat(CHUNK_MAX_CP / 7)
      .slice(0, CHUNK_MAX_CP - first.length - last.length - 3)} ${last} `;

  test('DC-50 DC-91 words are counted over all the pieces of a long body, while grep finds a phrase across two', async () => {
    const { ref } = await editionOf({
      'long.md': passage('dragon', 'frosted') + passage('harbors', 'castle'),
      'short.md': 'frosted harbors in one passage',
      'half.md': 'a dragon',
    });
    assert.deepEqual(await found(ref, 'dragon castle'), ['long.md', 'half.md']);
    const grep = await runGrep(store.db, ref, { pattern: 'frosted harbors' });
    assert.deepEqual(
      grep.results.map((r) => r.path),
      ['long.md', 'short.md'],
    );
  });

  test('DC-50 pages of documents that hold different numbers of the words lose and repeat none', async () => {
    const { ref } = await editionOf({
      'a.md': 'one',
      'b.md': 'one two three',
      'c.md': 'one two',
      'd.md': 'one two three',
      'e.md': 'one',
    });
    assert.deepEqual(await allPages(ref, 'one two three', { limit: 2 }), [
      'b.md',
      'd.md',
      'c.md',
      'a.md',
      'e.md',
    ]);
  });

  test('DC-50 the line of a hit is counted from the start of the document, not of its chunk', async () => {
    const paragraph = 'filler 🚀 line of the text\r\n'.repeat(120);
    const body = [paragraph, paragraph, 'the needle is here', paragraph].join(
      '\r\n\r\n',
    );
    const { ref } = await editionOf({ 'a.md': body });
    const { items } = await search(ref, 'needle');
    assert.equal(
      must(items[0]).line,
      body.split('\n').findIndex((line) => line.includes('needle')) + 1,
    );
  });

  test('DC-50 every word of a body too large for one search vector is found', async () => {
    // As many hyphenated words of distinct halves as a written body holds (DC-84). PostgreSQL keeps
    // the whole word and each half, so the vector outgrows the text threefold.
    const half = (letter: number, i: number) =>
      (letter * 36 ** 3 + i).toString(36);
    const words = Array.from(
      { length: 52_428 },
      (_, i) => `${half(10, i)}-${half(20, i)}`,
    );
    const body = words.join(' ');
    // PostgreSQL refuses a vector over 1 MiB, and one of the whole body would be larger.
    await assert.rejects(
      store.rows(sql`
        SELECT
          to_tsvector('simple', ${body})
      `),
      // 54000: a limit of PostgreSQL itself is exceeded.
      (error: Error) => String(error.cause).includes('database error 54000'),
    );
    const { id, ref } = await editionOf({ 'big.md': body });
    const [indexed] = await store.rows<{ n: number }>(sql`
      SELECT
        count(DISTINCT word)::int n
      FROM
        collection_search_chunk c,
        unnest(tsvector_to_array(c.tsv)) word
      WHERE
        collection_id = ${id}
    `);
    assert.equal(must(indexed).n, words.length * 3);
    assert.deepEqual(await found(ref, must(words.at(-1))), ['big.md']);
  });

  test('DC-52 an old edition whose text is no longer indexed is still searched and grepped', async () => {
    const { id, ref, made } = await editionOf({
      'a.md': 'the old lantern',
      'b.md': 'a lamp',
    });
    await commit(store.db, id, [
      change(made.at('a.md'), { body: 'the new lamp' }),
    ]);
    assert.equal(
      await store.count(
        sql`collection_search_text WHERE collection_id = ${id} AND text like '%lantern'`,
      ),
      0,
    );
    assert.deepEqual(await found(ref, 'lantern'), ['a.md']);
    const grep = await runGrep(store.db, ref, { pattern: 'lantern' });
    assert.deepEqual(
      grep.results.map((r) => r.path),
      ['a.md'],
    );
  });

  test('DC-59 a working text scores exactly as its committed copy', async () => {
    const bodies = {
      '1.md': 'lanterns beta gamma',
      '2.md': 'lanterns delta lanterns',
      '3.md': `lanterns ${'filler '.repeat(700)}lanterns`,
    };
    const { ref } = await editionOf(bodies);
    const texts = Object.entries(bodies).map(([id, text]) => ({ id, text }));
    const working = await store.db.transaction((tx) =>
      services.search.rankWorkingBodies(tx, texts, 'lant beta delta'),
    );
    assert.ok(working.kind === 'ok');
    assert.equal(working.ranked.length, 3);
    const stored = await search(ref, 'lant beta delta');
    assert.deepEqual(
      new Map(working.ranked.map((r) => [r.id, r.score])),
      new Map(stored.items.map((i) => [i.path, i.score])),
    );
  });
});

describe('metadata search', () => {
  let ref: EditionRef;
  beforeAll(async () => {
    const id = await newCollection(store.db);
    await commit(store.db, id, [
      create('notes/a_b.md', 'x', { title: 'Plain' }),
      create('notes/axb.md', 'x', { title: 'Other' }),
      create('notes/c.md', 'x', { title: '100% done' }),
      create('notes/d.md', 'x', { title: 'Back\\slash' }),
      create('notes/e.md', 'x', { title: 'Zed', labels: ['50%_off', 'Alpha'] }),
      create('notes/f.md', 'beacon in the body only', { title: 'ABC' }),
      create('notes/Abc.md', 'x', { title: 'abc' }),
      create('notes/Z.md', 'x', { title: 'Last of the capitals' }),
    ]);
    ref = refOf(id, 1);
  });
  const meta = (query: string) => found(ref, query, { mode: 'metadata' });

  test.each([
    ['a_b', ['notes/a_b.md']],
    ['_', ['notes/a_b.md', 'notes/e.md']],
    ['%', ['notes/c.md', 'notes/e.md']],
    ['50%_off', ['notes/e.md']],
    ['\\', ['notes/d.md']],
  ])(
    'DC-51 the LIKE metacharacters of %s are literal',
    async (query, paths) => {
      assert.deepEqual(await meta(query), paths);
    },
  );

  test.each([
    ['a title', 'Plain', ['notes/a_b.md']],
    ['a label', 'Alpha', ['notes/e.md']],
    ['a path', 'notes/axb', ['notes/axb.md']],
    ['a title in its own case', 'ABC', ['notes/f.md']],
    ['no body', 'beacon', []],
  ])('DC-51 metadata search matches %s', async (_, query, paths) => {
    assert.deepEqual(await meta(query), paths);
  });

  test('DC-51 pages of metadata hits are in path order by bytes and lose none', async () => {
    assert.deepEqual(
      await allPages(ref, 'notes/', { mode: 'metadata', limit: 2 }),
      [
        'notes/Abc.md',
        'notes/Z.md',
        'notes/a_b.md',
        'notes/axb.md',
        'notes/c.md',
        'notes/d.md',
        'notes/e.md',
        'notes/f.md',
      ],
    );
  });
});

async function search(
  ref: EditionRef,
  query: string,
  extra: Partial<SearchInput> = {},
) {
  const result = await services.search.searchDocuments(store.db, ref, {
    query,
    mode: 'content',
    limit: 100,
    authorize: allow,
    ...extra,
  });
  assert.ok(result.kind === 'ok', JSON.stringify(result));
  assert.equal(result.incomplete, undefined);
  return result;
}

function pathsOf(items: readonly SearchItem[]): string[] {
  return items.map((i) => i.path);
}

async function found(...args: Parameters<typeof search>): Promise<string[]> {
  return pathsOf((await search(...args)).items);
}

/** The paths of every page of a search, one page after the other. */
async function allPages(
  ref: EditionRef,
  query: string,
  extra: Partial<SearchInput>,
) {
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await search(ref, query, { ...extra, cursor });
    seen.push(...pathsOf(page.items));
    cursor = page.nextCursor;
  } while (cursor !== undefined && seen.length < 100);
  return seen;
}

/** The first edition of a new collection that holds these bodies. */
async function editionOf(bodies: Record<string, string>) {
  const id = await newCollection(store.db);
  const made = await commit(
    store.db,
    id,
    Object.entries(bodies).map(([path, body]) => create(path, body)),
  );
  return { id, ref: refOf(id, 1), made };
}

test.each(['content', 'metadata'] as const)(
  'DC-45 DC-50 DC-51 a %s hit carries the document and version ids live at the searched edition',
  async (mode) => {
    const { id, made } = await editionOf({ 'dragon.md': 'the dragon sleeps' });
    const old = made.at('dragon.md');
    const { at } = await commit(store.db, id, [
      change(old, { body: 'the dragon flies' }),
    ]);
    for (const [edition, live] of [old, at('dragon.md')].entries()) {
      const { items } = await search(refOf(id, edition + 1), 'dragon', {
        mode,
      });
      assert.deepEqual(
        items.map((i) => [i.documentId, i.versionId]),
        [[live.documentId, live.versionId]],
      );
    }
  },
);
