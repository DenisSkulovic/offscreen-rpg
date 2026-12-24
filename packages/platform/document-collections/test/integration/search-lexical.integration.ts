// Search and grep specification over the lexical specimen of
// retrieval/specimens/postgres-search.py, run through the product operations, plus websearch
// semantics on small and 8 MiB multi-chunk bodies, passage-level cases, ranking, metadata,
// masking, authorize-first, edition checks, history, working-body ranking and `line`.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { type EditionRef, type SearchItem } from '../../src/index.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  alice,
  byPathC,
  commit,
  commitMany,
  create,
  headEdition,
  newCollection,
  refOf,
} from '../fixtures/search.js';
import { must } from '../fixtures/must.js';
import { chunkBounds } from '../../src/texts/body.rules.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const snapshot = createDocumentCollectionServices();

let fx: CollectionsFixture | undefined;
let db: Db;
before(async () => {
  fx = await provision();
  db = fx.runtime;
  await setupLexical();
});
after(async () => {
  await fx?.cleanup();
});

const ok = () => Promise.resolve();
async function search(
  ref: EditionRef,
  query: string,
  extra: {
    masked?: Set<string> | undefined;
    limit?: number;
    cursor?: string | undefined;
    mode?: 'content' | 'metadata';
  } = {},
) {
  return createDocumentCollectionServices().search.searchDocuments(db, ref, {
    query,
    mode: extra.mode ?? 'content',
    limit: extra.limit ?? 100,
    cursor: extra.cursor,
    maskedDocumentIds: extra.masked,
    authorize: ok,
  });
}
async function items(
  ref: EditionRef,
  query: string,
  masked?: Set<string>,
): Promise<SearchItem[]> {
  const result = await search(ref, query, { masked });
  assert.equal(result.kind, 'ok', JSON.stringify(result));
  assert.equal(result.incomplete, undefined);
  assert.equal(result.nextCursor, undefined);
  return [...result.items];
}
const pathsOf = (list: readonly SearchItem[]) => list.map((i) => i.path);

// ======================================================================= the 46-case port

interface Spec {
  key: string;
  coll: 'W' | 'B' | 'H';
  path: string;
  body: string;
}
const REPEAT = 'quiet cedar wind '.repeat(400);
const SPEC = {
  w1: {
    key: 'm',
    path: 'characters/mara-old.md',
    body: 'Mara knows only the rumor called Old Beacon.',
  },
  w1b: {
    key: 'm',
    path: 'characters/mara.md',
    body: 'Mara heard the lighthouse warning but never learned its location.',
  },
  removed: {
    key: 'removed',
    path: 'removed.md',
    body: 'A removed document contains retiredbeacon.',
  },
  plan: {
    key: 'plan',
    path: 'private/plan.md',
    body: 'A private revelation: secret lantern password is tideglass.',
  },
  distant: {
    key: 'distant',
    path: 'manuscript/distant.md',
    body: `Mara ${REPEAT} lighthouse`,
  },
  unicode: {
    key: 'unicode',
    path: 'notes/unicode.md',
    body: '🚀 é\r\n100%_\\literal',
  },
  traitor: {
    key: 'traitor',
    path: 'manuscript/traitor.md',
    body: `Mara ${REPEAT} traitor`,
  },
  multi: {
    key: 'multi',
    path: 'notes/multilingual.md',
    body: 'Lietuvos miškai ir Vilniaus gatvės. Русский маяк. running runners run.',
  },
  sister: {
    key: 'sister',
    path: 'manuscript/sister.md',
    body: 'The captain promised to protect his sister at any cost.',
  },
  captain: {
    key: 'captain',
    path: 'characters/captain.md',
    body: 'Mara distrusts the captain.',
  },
  renamed: {
    key: 'renamed',
    path: 'old-path.md',
    body: 'The existing file will be renamed.',
  },
  deleted: {
    key: 'deleted',
    path: 'delete-me.md',
    body: 'The existing file will be deleted.',
  },
  chart1: {
    key: 'chart',
    path: 'maps/old.md',
    body: 'Adopted old chart: amber compass, storm passage.',
  },
  chart2: {
    key: 'chart',
    path: 'maps/current.md',
    body: 'New live chart: silver compass, changed passage.',
  },
  long: {
    key: 'long',
    path: 'books/long.md',
    body: `${'word '.repeat(17000)}tailclue covenant`,
  },
  hidden: {
    key: 'hidden',
    path: 'hidden/record.md',
    body: 'tideglass tideglass amber compass lighthouse Mara hidden foreign record',
  },
} satisfies Record<string, Omit<Spec, 'coll'>>;
// U+0301 combining accent: `e` + U+0301 is the specimen's decomposed é.
SPEC.unicode.body = '🚀 é\r\n100%_\\literal';

const TEMPLATES = [
  'harbor boats sail in rain; a merchant writes a letter. ',
  'forest cedar moss and stone; a hunter follows tracks. ',
  'castle guards prepare a feast; a herald carries news. ',
  'market copper silver and grain; a traveller buys bread. ',
  'mountain winter frost and wind; villagers mend a bridge. ',
  'river willow reeds and sand; a fisherman watches clouds. ',
  'garden flowers seeds and soil; a keeper gathers herbs. ',
  'desert stars dunes and dust; a caravan rests at dusk. ',
];
const generated = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    path: `generated/doc-${String(i)}.md`,
    body: `Record ${String(i)} ${Array.from({ length: 12 }, (_, j) => `${String(TEMPLATES[(i * 13 + j * 7 + j * j) % 8])}folio ${String((i * 17 + j * 11) % 257)}`).join(' ')}`,
  }));

let lexWriterCollectionId: string;
let lexBookCollectionId: string;
let lexHiddenCollectionId: string;
const keyOfId = new Map<string, string>(); // documentId -> key
const idOfKey = new Map<string, string>();
const keyOfPath = new Map<string, string>();
const refs: Record<string, EditionRef[]> = {};

async function setupLexical() {
  lexWriterCollectionId = await newCollection(db, 'lex-W');
  lexBookCollectionId = await newCollection(db, 'lex-B');
  lexHiddenCollectionId = await newCollection(db, 'lex-H');
  const reg = (
    _coll: string,
    _edition: number,
    r: { changed: readonly { documentId: string; path: string }[] },
  ) => {
    for (const c of r.changed) {
      const spec = Object.values(SPEC).find((s) => s.path === c.path);
      if (spec) {
        keyOfId.set(c.documentId, spec.key);
        idOfKey.set(spec.key, c.documentId);
        keyOfPath.set(c.path, spec.key);
      }
    }
  };
  // Edition 1 of W: the old Mara and a document removed at edition 2.
  const w1 = await commit(db, lexWriterCollectionId, [
    create(SPEC.w1.path, SPEC.w1.body),
    create(SPEC.removed.path, SPEC.removed.body),
  ]);
  reg('W', 1, w1);
  const mara = must(w1.changed.find((c) => c.path === SPEC.w1.path));
  const removed = must(w1.changed.find((c) => c.path === SPEC.removed.path));
  const w2 = await commit(db, lexWriterCollectionId, [
    {
      kind: 'update',
      documentId: mara.documentId,
      expectedVersionId: mara.versionId,
      path: SPEC.w1b.path,
      body: SPEC.w1b.body,
    },
    {
      kind: 'remove',
      documentId: removed.documentId,
      expectedVersionId: removed.versionId,
    },
    ...[
      SPEC.plan,
      SPEC.distant,
      SPEC.unicode,
      SPEC.traitor,
      SPEC.multi,
      SPEC.sister,
      SPEC.captain,
      SPEC.renamed,
      SPEC.deleted,
    ].map((s) => create(s.path, s.body)),
  ]);
  reg('W', 2, w2);
  assert.equal(w2.edition, 2);
  await commitMany(db, lexWriterCollectionId, generated(600));
  // B: edition 1 holds the old chart and the long book; edition 2 the changed chart.
  const b1 = await commit(db, lexBookCollectionId, [
    create(SPEC.chart1.path, SPEC.chart1.body),
    create(SPEC.long.path, SPEC.long.body),
  ]);
  reg('B', 1, b1);
  const chart = must(b1.changed.find((c) => c.path === SPEC.chart1.path));
  const b2 = await commit(db, lexBookCollectionId, [
    {
      kind: 'update',
      documentId: chart.documentId,
      expectedVersionId: chart.versionId,
      path: SPEC.chart2.path,
      body: SPEC.chart2.body,
    },
  ]);
  reg('B', 2, b2);
  const h1 = await commit(db, lexHiddenCollectionId, [
    create(SPEC.hidden.path, SPEC.hidden.body),
  ]);
  reg('H', 1, h1);
  // W has later generated editions; the specimen's writer scope is W@2 (generated docs are
  // created after edition 2 and are filtered by scope ref below through W3).
  refs.writer = [
    refOf(lexWriterCollectionId, 2),
    refOf(lexBookCollectionId, 1),
  ];
  refs.player = [refOf(lexWriterCollectionId, 2)];
  refs.history = [refOf(lexWriterCollectionId, 1)];
  refs.ordinary = [refOf(lexBookCollectionId, 2)];
  refs.other = [refOf(lexHiddenCollectionId, 1)];
}

const keysOf = (list: readonly SearchItem[]) =>
  [
    ...new Set(list.map((i) => keyOfId.get(i.documentId) ?? `?${i.path}`)),
  ].sort();

describe('lexical specimen cases', () => {
  // Derived search text exists for the open versions (and for eager indexed editions); older
  // editions are searched on demand, so coverage is asserted over the head only.
  const coverage = async (collectionId: string) => {
    const { rows } = await db.execute<{ n: string }>(sql`
      select count(*) as n from collection_document_version v
      left join collection_search_chunk c on c.collection_id = v.collection_id and c.text_id = v.body_text_id
      where v.collection_id = ${collectionId}::uuid and v.to_edition is null and c.text_id is null`);
    return Number(rows[0]?.n);
  };
  test('DC-20 DC-67 a refused edit leaves bodies, search text and chunks unchanged', async () => {
    const count = async () =>
      Number(
        (
          await db.execute<{ n: string }>(
            sql`select (select count(*) from stored_text) + (select count(*) from collection_search_chunk) as n`,
          )
        ).rows[0]?.n,
      );
    const before = await count();
    const stale = await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      {
        collectionId: lexWriterCollectionId,
        operationId: randomUUID(),
        baseEdition: await headEdition(db, lexWriterCollectionId),
        changes: [
          create('rollback/new.md', 'rollback-marker body'),
          {
            kind: 'remove',
            documentId: randomUUID(),
            expectedVersionId: randomUUID(),
          },
        ],
      },
    );
    assert.equal(stale.kind, 'conflict');
    assert.equal(await count(), before);
    const marker = await db.execute<{ n: string }>(
      sql`select count(*) as n from collection_search_text where text like 'rollback-marker%'`,
    );
    assert.equal(Number(marker.rows[0]?.n), 0);
    assert.equal(await coverage(lexWriterCollectionId), 0);
  });
  test('DC-39 DC-50 a higher-scoring document committed in another collection does not change ranked results', async () => {
    const before = await items(
      refOf(lexWriterCollectionId, 2),
      'Mara lighthouse',
    );
    await commit(db, lexHiddenCollectionId, [
      create('other/new.md', 'Mara lighthouse Mara lighthouse'),
    ]);
    assert.deepEqual(
      await items(refOf(lexWriterCollectionId, 2), 'Mara lighthouse'),
      before,
    );
    assert.deepEqual(
      keysOf(await items(refOf(lexHiddenCollectionId, 1), 'Mara lighthouse')),
      ['hidden'],
    );
  });
});

// ======================================================================= websearch semantics

describe('websearch semantics on a small body and an 8 MiB multi-chunk body', () => {
  let websearchCollectionId: string;
  let big: { ref: EditionRef; id: string; text: string };
  const small: [string, string][] = [
    ['s/1.md', 'alpha beta gamma'],
    ['s/2.md', 'alpha delta'],
    ['s/3.md', 'beta epsilon alpha'],
    ['s/4.md', 'gamma only'],
    ['s/5.md', 'a red apple pie'],
    ['s/6.md', 'apple red pie'],
  ];
  const wordChunkSize = 7;
  const vocabulary = Array.from(
    { length: 1500 },
    (_, i) =>
      `w${[4, 3, 2, 1, 0].map((k) => String.fromCharCode(97 + (Math.floor(i / 26 ** k) % 26))).join('')}x`,
  );
  before(async () => {
    websearchCollectionId = await newCollection(db, 'websearch');
    const total = 1_048_000;
    const words = Array.from({ length: total }, (_, i) =>
      must(vocabulary[(i * 7919 + (i >> 5)) % vocabulary.length]),
    );
    assert.ok(words.every((w) => w.length === wordChunkSize));
    const cut = (text: string) => chunkBounds(text);
    const filler = words.join(' ');
    const bounds = cut(filler);
    assert.ok(bounds.length > 1500, `${String(bounds.length)} chunks`);
    const boundAt = (k: number) => must(bounds[k], `chunk ${String(k)}`);
    const startWord = (k: number) => boundAt(k).startCp / (wordChunkSize + 1);
    const put = (index: number, probe: string) => {
      words[index] = probe.padEnd(wordChunkSize, ' ');
    };
    put(startWord(3) + 5, 'dragon');
    put(startWord(1800) + 5, 'castle');
    put(startWord(1000) + 5, 'amber');
    put(startWord(1000) + 25, 'lantern');
    put(startWord(1500) + 7, 'ancient');
    put(startWord(1500) + 8, 'citadel');
    const boundary = boundAt(2000).endCp / (wordChunkSize + 1);
    put(boundary - 1, 'frosted');
    put(boundary, 'harbors');
    const text = words.join(' ');
    assert.deepEqual(
      cut(text),
      bounds,
      'probe words must not move any chunk boundary',
    );
    assert.ok(Buffer.byteLength(text) <= 8_388_608);
    const c = await commit(db, websearchCollectionId, [
      ...small.map(([p, b]) => create(p, b)),
      create('big.md', text),
      create('s/7.md', 'frosted harbors in one chunk'),
    ]);
    big = {
      ref: refOf(websearchCollectionId, c.edition),
      id: must(c.changed.find((x) => x.path === 'big.md')).documentId,
      text,
    };
  });
  const names = async (query: string) =>
    pathsOf(await items(big.ref, query)).sort();

  test('DC-50 small body: AND, OR, phrase and -term (PostgreSQL websearch)', async () => {
    assert.deepEqual(await names('alpha beta'), ['s/1.md', 's/3.md']);
    assert.deepEqual(await names('alpha OR gamma'), [
      's/1.md',
      's/2.md',
      's/3.md',
      's/4.md',
    ]);
    assert.deepEqual(await names('"red apple"'), ['s/5.md']);
    assert.deepEqual(await names('"apple red"'), ['s/6.md']);
    assert.deepEqual(await names('alpha -beta'), ['s/2.md']);
    assert.deepEqual(await names('alpha beta -gamma'), ['s/3.md']);
    assert.deepEqual(await names('apple red pie'), ['s/5.md', 's/6.md']);
  });
  test('DC-50 DC-91 8 MiB body: AND, OR, phrase and -term, passage level', async () => {
    assert.ok(Buffer.byteLength(big.text) > 8_300_000);
    assert.deepEqual(
      await names('dragon castle'),
      [],
      'terms in different chunks: documented miss',
    );
    assert.deepEqual(
      await names('dragon -castle'),
      ['big.md'],
      'negation is per chunk: documented match',
    );
    assert.deepEqual(await names('dragon OR castle'), ['big.md']);
    assert.deepEqual(await names('castle'), ['big.md']);
    assert.deepEqual(await names('"ancient citadel"'), ['big.md']);
    assert.deepEqual(await names('amber lantern'), ['big.md']);
    assert.deepEqual(
      await names('amber -lantern'),
      [],
      'same-chunk exclusion works',
    );
    assert.deepEqual(await names('amber -castle'), ['big.md']);
    assert.deepEqual(await names('"citadel ancient"'), []);
  });
  test('DC-59 rankWorkingBodies equals the stored ranking on small bodies, in one call', async () => {
    const texts = small.map(([, b], i) => ({ id: `t${String(i)}`, text: b }));
    for (const query of [
      'alpha',
      'alpha beta',
      'alpha OR gamma',
      '"red apple"',
      'alpha -beta',
    ]) {
      const working = await db.transaction((tx) =>
        snapshot.search.rankWorkingBodies(tx, texts, query),
      );
      assert.ok(working.kind === 'ok');
      const stored = await db.execute<{ id: string; score: string }>(sql`
        select v.path as id, max(ts_rank(c.tsv, websearch_to_tsquery('simple', ${query})))::text as score
        from collection_document_version v join collection_search_chunk c on c.collection_id = v.collection_id and c.text_id = v.body_text_id
        where v.collection_id = ${websearchCollectionId}::uuid and v.path like 's/_.md' and v.to_edition is null
          and c.tsv @@ websearch_to_tsquery('simple', ${query}) group by v.path`);
      const byText = new Map(stored.rows.map((r) => [r.id, Number(r.score)]));
      const expected = new Map(
        working.ranked.map((r) => [
          must(small[Number(r.id.slice(1))])[0],
          r.score,
        ]),
      );
      assert.deepEqual(
        [...expected].sort(),
        [...byText].filter(([p]) => p !== 's/7.md').sort(),
        query,
      );
    }
  });
});

// ======================================================================= ranking

describe('ranking order and keyset cursor', () => {
  let rankingCollectionId: string;
  let ref: EditionRef;
  const tie = [
    'B.md',
    'a.md',
    'Z/x.md',
    'z.md',
    'é.md',
    '_u.md',
    'ab.md',
    'a/b.md',
    'A.md',
    '~t.md',
  ];
  before(async () => {
    rankingCollectionId = await newCollection(db, 'ranking');
    const docs = [
      ...tie.map((p) => ({ path: `r/${p}`, body: 'beacon light' })),
      ...['one', 'two', 'three'].map((n) => ({
        path: `r/hi-${n}.md`,
        body: 'beacon beacon beacon light',
      })),
      { path: 'r/lo.md', body: 'beacon' },
      { path: 'r/none.md', body: 'lantern only' },
    ];
    ref = refOf(
      rankingCollectionId,
      (
        await commit(
          db,
          rankingCollectionId,
          docs.map((d) => create(d.path, d.body)),
        )
      ).edition,
    );
  });
  async function expectedOrder(query: string) {
    const { rows } = await db.execute<{
      document_id: string;
      path: string;
      score: string;
    }>(sql`
      select v.document_id::text, v.path, max(ts_rank(c.tsv, websearch_to_tsquery('simple', ${query})))::text as score
      from collection_document_version v join collection_search_chunk c on c.collection_id = v.collection_id and c.text_id = v.body_text_id
      where v.collection_id = ${rankingCollectionId}::uuid and v.to_edition is null
        and c.tsv @@ websearch_to_tsquery('simple', ${query}) group by v.document_id, v.path`);
    return rows
      .map((r) => ({ id: r.document_id, path: r.path, score: Number(r.score) }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          byPathC(a.path, b.path) ||
          (a.id < b.id ? -1 : 1),
      );
  }
  test('DC-50 DC-53 keyset cursor continuity across tied scores for every page size; a foreign cursor is refused', async () => {
    const want = (await expectedOrder('beacon')).map((w) => w.id);
    for (const limit of [1, 2, 3, 4, 5, 7]) {
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 30; guard++) {
        const page = await search(ref, 'beacon', { limit, cursor });
        assert.ok(page.kind === 'ok');
        assert.ok(page.items.length <= limit);
        seen.push(...page.items.map((i) => i.documentId));
        cursor = page.nextCursor;
        if (cursor === undefined) {
          break;
        }
        assert.equal(page.items.length, limit);
      }
      assert.deepEqual(seen, want, `limit ${String(limit)}`);
    }
    assert.deepEqual(await search(ref, 'beacon', { cursor: 'garbage' }), {
      kind: 'invalid-cursor',
    });
    const page = await search(ref, 'beacon', { limit: 2 });
    assert.ok(page.kind === 'ok' && page.nextCursor);
    // a cursor of another query or mode is refused
    assert.deepEqual(await search(ref, 'light', { cursor: page.nextCursor }), {
      kind: 'invalid-cursor',
    });
    assert.deepEqual(
      await search(ref, 'beacon', {
        cursor: page.nextCursor,
        mode: 'metadata',
      }),
      { kind: 'invalid-cursor' },
    );
  });
  test('DC-58 masking applies before ranking and limit', async () => {
    const want = await expectedOrder('beacon');
    const mask = new Set(want.slice(0, 2).map((w) => w.id));
    const got = await search(ref, 'beacon', { masked: mask, limit: 3 });
    assert.ok(got.kind === 'ok');
    assert.deepEqual(
      got.items.map((i) => i.documentId),
      want.slice(2, 5).map((w) => w.id),
    );
    assert.ok(got.nextCursor);
  });
});

// ======================================================================= metadata mode

describe('metadata mode over path, title and labels', () => {
  let metadataCollectionId: string;
  let ref: EditionRef;
  before(async () => {
    metadataCollectionId = await newCollection(db, 'metadata');
    const c = await commit(db, metadataCollectionId, [
      create('notes/a_b.md', 'x', { title: 'Plain' }),
      create('notes/axb.md', 'x', { title: 'Other' }),
      create('notes/c.md', 'x', { title: '100% done' }),
      create('notes/d.md', 'x', { title: 'Back\\slash' }),
      create('notes/e.md', 'x', { title: 'Zed', labels: ['50%_off', 'Alpha'] }),
      create('notes/f.md', 'beacon in the body only', { title: 'ABC' }),
      create('notes/Abc.md', 'x', { title: 'abc' }),
    ]);
    ref = refOf(metadataCollectionId, c.edition);
  });
  const meta = async (query: string) => {
    const r = await search(ref, query, { mode: 'metadata' });
    assert.ok(r.kind === 'ok', JSON.stringify(r));
    assert.ok(r.items.every((i) => i.line === null));
    return pathsOf(r.items);
  };
  test('DC-51 LIKE metacharacters are literal', async () => {
    assert.deepEqual(await meta('a_b'), ['notes/a_b.md']);
    assert.deepEqual(await meta('_'), ['notes/a_b.md', 'notes/e.md']);
    assert.deepEqual(await meta('%'), ['notes/c.md', 'notes/e.md']);
    assert.deepEqual(await meta('50%_off'), ['notes/e.md']);
    assert.deepEqual(await meta('k\\s'), ['notes/d.md']);
    assert.deepEqual(await meta('\\'), ['notes/d.md']);
  });
  test('DC-51 path, title and label fields are each searched; body is not; case-sensitive', async () => {
    assert.deepEqual(await meta('Plain'), ['notes/a_b.md']);
    assert.deepEqual(await meta('Alpha'), ['notes/e.md']);
    assert.deepEqual(await meta('notes/axb'), ['notes/axb.md']);
    assert.deepEqual(await meta('beacon'), []);
    assert.deepEqual(await meta('ABC'), ['notes/f.md']);
    assert.deepEqual(await meta('abc'), ['notes/Abc.md']);
    assert.deepEqual(await meta('alpha'), []);
  });
  test('DC-51 DC-58 ordered by path (C), cursor continuity, masking', async () => {
    const all = await meta('notes/');
    assert.deepEqual(all, [...all].sort(byPathC));
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const page = await search(ref, 'notes/', {
        mode: 'metadata',
        limit: 2,
        cursor,
      });
      assert.ok(page.kind === 'ok');
      seen.push(...pathsOf(page.items));
      cursor = page.nextCursor;
      if (!cursor) {
        break;
      }
    }
    assert.deepEqual(seen, all);
    const first = await search(ref, 'notes/', { mode: 'metadata' });
    assert.ok(first.kind === 'ok');
    const masked = await search(ref, 'notes/', {
      mode: 'metadata',
      masked: new Set([must(first.items[0]).documentId]),
      limit: 100,
    });
    assert.ok(masked.kind === 'ok');
    assert.deepEqual(pathsOf(masked.items), all.slice(1));
  });
});

describe('authorize first, nonexistent and future editions', () => {
  test('DC-42 documentHistory lists versions up to the scope edition, newest first, keyset paged', async () => {
    const historyId = await newCollection(db, 'history');
    const e1 = await commit(db, historyId, [
      create('h.md', 'v1'),
      create('other.md', 'o1'),
    ]);
    const d = must(e1.changed.find((c) => c.path === 'h.md'));
    const e2 = await commit(db, historyId, [
      {
        kind: 'update',
        documentId: d.documentId,
        expectedVersionId: d.versionId,
        body: 'v2',
      },
    ]);
    const e3 = await commit(db, historyId, [
      {
        kind: 'rename',
        documentId: d.documentId,
        expectedVersionId: must(e2.changed[0]).versionId,
        path: 'h2.md',
      },
    ]);
    const e4 = await commit(db, historyId, [
      {
        kind: 'update',
        documentId: d.documentId,
        expectedVersionId: must(e3.changed[0]).versionId,
        body: 'v4',
      },
    ]);
    const hist = async (
      edition: number,
      options: { beforeEdition?: number; limit?: number } = {},
    ) => {
      const r = await snapshot.reading.readDocumentHistory(
        db,
        refOf(historyId, edition),
        d.documentId,
        {
          authorize: ok,
          ...options,
        },
      );
      assert.ok(r.kind === 'ok', JSON.stringify(r));
      return r;
    };
    assert.deepEqual(
      (await hist(3)).versions.map((v) => [v.fromEdition, v.path]),
      [
        [3, 'h2.md'],
        [2, 'h.md'],
        [1, 'h.md'],
      ],
    );
    assert.deepEqual(
      (await hist(1)).versions.map((v) => v.fromEdition),
      [1],
    );
    assert.deepEqual(
      (await hist(e4.edition)).versions.map((v) => v.fromEdition),
      [4, 3, 2, 1],
    );
    const p1 = await hist(4, { limit: 2 });
    assert.deepEqual(
      p1.versions.map((v) => v.fromEdition),
      [4, 3],
    );
    assert.equal(p1.nextBeforeEdition, 3);
    const p2 = await hist(4, { limit: 2, beforeEdition: p1.nextBeforeEdition });
    assert.deepEqual(
      p2.versions.map((v) => v.fromEdition),
      [2, 1],
    );
    assert.equal(p2.nextBeforeEdition, undefined);
    assert.deepEqual(
      await snapshot.reading.readDocumentHistory(
        db,
        refOf(historyId, 5),
        d.documentId,
        {
          authorize: ok,
        },
      ),
      { kind: 'not-available' },
    );
    assert.deepEqual(
      await snapshot.reading.readDocumentHistory(
        db,
        refOf(historyId, 4),
        'not-a-uuid',
        {
          authorize: ok,
        },
      ),
      { kind: 'not-available' },
    );
    assert.deepEqual(
      await snapshot.reading.readDocumentHistory(
        db,
        refOf(historyId, 4),
        d.documentId,
        {
          authorize: ok,
          beforeEdition: 0,
        },
      ),
      { kind: 'invalid-cursor' },
    );
  });
});

// ======================================================================= line

describe('line correctness', () => {
  let lineCollectionId: string;
  let ref: EditionRef;
  const para = (tag: string, n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `${tag} filler line ${String(i)} with 🚀 text and some padding words here`,
    ).join('\r\n');
  const multi = [
    para('p1', 40),
    para('p2', 40),
    `${para('p3', 20)}\r\nthe zzterm appears here once\r\n${para('p3b', 20)}`,
    para('p4', 40),
    para('p5', 40),
    para('p6', 40),
  ].join('\n\n');
  const single =
    'intro 🚀 line\r\nsecond line\r\n\r\nthird 🚀🚀 Dragon here\r\nfifth';
  before(async () => {
    lineCollectionId = await newCollection(db, 'lines');
    ref = refOf(
      lineCollectionId,
      (
        await commit(db, lineCollectionId, [
          create('l/single.md', single),
          create('l/multi.md', multi),
          create('l/crlf.md', 'a\r\nb\r\nneedle here\r\nc'),
        ])
      ).edition,
    );
    assert.ok(chunkBounds(multi).length >= 3);
  });
  const line = async (query: string, path: string) =>
    (await items(ref, query)).find((i) => i.path === path)?.line;
  const expected = (body: string, term: RegExp) =>
    body.split('\n').findIndex((l) => term.test(l)) + 1;
  test('DC-50 multi chunk: the line is document-relative, not chunk-relative', async () => {
    assert.ok(expected(multi, /zzterm/) > 30);
    assert.equal(await line('zzterm', 'l/multi.md'), expected(multi, /zzterm/));
    assert.equal(
      await line('zzterm -nothing', 'l/multi.md'),
      expected(multi, /zzterm/),
    );
    assert.equal(
      await line('"zzterm appears"', 'l/multi.md'),
      expected(multi, /zzterm/),
    );
    assert.equal(
      await line('-nothing zzterm', 'l/multi.md'),
      expected(multi, /zzterm/),
    );
  });
});
