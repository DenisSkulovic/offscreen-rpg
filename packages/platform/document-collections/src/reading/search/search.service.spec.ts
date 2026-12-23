import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { CorruptContentError } from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  beginsOf,
  editionCheck,
  indexedEdition,
  indexedTexts,
  liveDocuments,
  ranking,
  searchDeadline,
} from '../../../test/fixtures/statements.js';
import { must } from '../../../test/fixtures/must.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { EditionReadingService } from '../editions/edition-reading.service.js';
import { cursorBinding, decodeCursor } from './cursor.rules.js';
import { workingChunkRows } from './ranking-bounds.rules.js';
import { SearchRepository } from './search.repository.js';
import { SearchService } from './search.service.js';

const editions = new EditionRepository();
const versions = new DocumentVersionRepository();
const texts = new DocumentTextService(
  new SearchTextRepository(),
  versions,
  createTextStore(),
);
const search = new SearchService(
  editions,
  new SearchRepository(),
  texts,
  new EditionReadingService(editions, versions, texts),
);

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const authorizeOk = () => Promise.resolve(undefined);
const deny = () => Promise.reject(new Error('denied'));
const content = {
  mode: 'content' as const,
  limit: 10,
  authorize: authorizeOk,
};
const metadata = {
  query: 'x',
  mode: 'metadata' as const,
  limit: 5,
  authorize: authorizeOk,
};
const level = (value: string): ExpectedStatement => ({
  statement: "current_setting('transaction_isolation')",
  answer: [{ level: value }],
});

test('DC-53 DC-88 a refused query or cursor opens no transaction', async () => {
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(
    await search.searchDocuments(db, ref, { ...content, query: 'or' }),
    { kind: 'invalid-query', reason: 'no-positive-terms' },
  );
  assert.deepEqual(
    await search.searchDocuments(db, ref, {
      ...content,
      query: 'x',
      cursor: 'garbage!',
    }),
    { kind: 'invalid-cursor' },
  );
  assert.deepEqual(statements, []);
});

test('DC-58 DC-88 a refused mask is invalid-query before any read, in both modes', async () => {
  const { db, statements } = scriptedDatabase();
  for (const mode of ['content', 'metadata'] as const) {
    assert.deepEqual(
      await search.searchDocuments(db, ref, {
        ...metadata,
        mode,
        maskedDocumentIds: new Set(['not-a-uuid']),
      }),
      { kind: 'invalid-query', reason: 'invalid-masked-id' },
    );
  }
  assert.deepEqual(statements, []);
});

test('DC-47 DC-39 DC-57 authorize runs first; a throw reads nothing and reaches the caller; a missing edition is not-available', async () => {
  const denied = scriptedDatabase();
  await assert.rejects(
    search.searchDocuments(denied.db, ref, { ...metadata, authorize: deny }),
    /denied/,
  );
  assert.deepEqual(denied.queries(), []);
  // No search statement for a missing edition: it would be refused.
  const missing = scriptedDatabase([editionCheck(ref, false)]);
  assert.deepEqual(await search.searchDocuments(missing.db, ref, metadata), {
    kind: 'not-available',
  });
});

test('DC-51 DC-52 a metadata search asks nothing of the index state and runs under the budget', async () => {
  const fake = scriptedDatabase([
    editionCheck(ref),
    searchDeadline,
    liveDocuments(ref, [], '%x%', 6),
  ]);
  assert.deepEqual(await search.searchDocuments(fake.db, ref, metadata), {
    kind: 'ok',
    items: [],
  });
  assert.match(
    beginsOf(fake)[0]?.text ?? '',
    /isolation level repeatable read/i,
  );
  assert.deepEqual(fake.queries()[1]?.values, ['10000']);
});

const hitRows = [1, 2, 3].map((n) => ({
  document_id: ID,
  version_id: ID,
  path: `p${String(n)}`,
  score: '0.1',
  chunk_text: 'a dragon',
  lines_before: '4',
  verified: true,
}));
const ranked = (found: Record<string, unknown>[], limit: number) =>
  scriptedDatabase([
    editionCheck(ref),
    indexedEdition(ref, true),
    searchDeadline,
    {
      statement: "websearch_to_tsquery('simple'",
      values: ['dragon', ref.collectionId, 4, 3, limit + 1],
      answer: found,
    },
  ]).db;

test('DC-50 a page gets a next cursor from the limit-th row; a limit over 100 returns 100 items', async () => {
  const result = await search.searchDocuments(ranked(hitRows, 2), ref, {
    ...content,
    query: 'dragon',
    limit: 2,
  });
  assert.ok(result.kind === 'ok');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0]?.line, 5);
  const binding = cursorBinding(ref, 'content', 'dragon');
  assert.equal(
    decodeCursor(result.nextCursor ?? '', binding, 'content')?.path,
    'p2',
  );
  const many = Array.from({ length: 150 }, (_, n) => ({
    ...hitRows[0],
    path: `q${String(n).padStart(3, '0')}`,
  }));
  const clamped = await search.searchDocuments(ranked(many, 100), ref, {
    ...content,
    query: 'dragon',
    limit: 1000,
  });
  assert.ok(clamped.kind === 'ok');
  assert.equal(clamped.items.length, 100);
  assert.equal(
    decodeCursor(clamped.nextCursor ?? '', binding, 'content')?.path,
    'q099',
  );
});

test('DC-76 search text that does not match its body fails the search and returns no hit', async () => {
  await assert.rejects(
    search.searchDocuments(
      ranked([hitRows[0] ?? {}, { ...hitRows[1], verified: false }], 10),
      ref,
      { ...content, query: 'dragon' },
    ),
    CorruptContentError,
  );
});

const failing = (code: string) => [
  editionCheck(ref),
  searchDeadline,
  {
    ...liveDocuments(ref, [], '%x%'),
    answer: Object.assign(new Error('x'), { code }),
  },
];

test('DC-78 DC-89 a statement timeout is reported as incomplete, not as no matches, and the transaction commits', async () => {
  const fake = scriptedDatabase(failing('57014'));
  assert.deepEqual(await search.searchDocuments(fake.db, ref, metadata), {
    kind: 'ok',
    items: [],
    incomplete: true,
  });
  const control = fake.statements.map(({ text }) => text.split(' ')[0]);
  assert.ok(control.includes('savepoint'));
  assert.equal(control.at(-1), 'commit');
});

test('DC-13 any other failure of a search statement reaches the caller', async () => {
  await assert.rejects(
    search.searchDocuments(
      scriptedDatabase(failing('XX000')).db,
      ref,
      metadata,
    ),
    /Failed query/,
  );
});

test('DC-77 a search retries its whole transaction once on a serialization failure, then throws', async () => {
  const { db } = scriptedDatabase([
    {
      statement: /^begin\b/i,
      times: 2,
      answer: Object.assign(new Error('Failed query'), { code: '40001' }),
    },
  ]);
  await assert.rejects(
    search.searchDocuments(db, ref, metadata),
    /Failed query/,
  );
});

test('DC-77 a search in the caller transaction refuses one that is not repeatable read, before any data query', async () => {
  for (const answer of [[{ level: 'read committed' }], []]) {
    const fake = scriptedDatabase([
      { statement: "current_setting('transaction_isolation')", answer },
    ]);
    await assert.rejects(
      fake.db.transaction((tx) => search.searchDocumentsAt(tx, ref, metadata)),
      /REPEATABLE READ/,
    );
  }
});

test('DC-47 a search in the caller transaction searches its snapshot, and refuses bad input before any query', async () => {
  const fake = scriptedDatabase([
    level('repeatable read'),
    editionCheck(ref),
    searchDeadline,
    liveDocuments(ref, [], '%x%'),
  ]);
  const result = await fake.db.transaction((tx) =>
    search.searchDocumentsAt(tx, ref, metadata),
  );
  assert.equal(result.kind, 'ok');
  assert.equal(beginsOf(fake).length, 1);
  const refused = scriptedDatabase();
  assert.deepEqual(
    await refused.db.transaction((tx) =>
      search.searchDocumentsAt(tx, ref, { ...metadata, query: '' }),
    ),
    { kind: 'invalid-query', reason: 'empty' },
  );
  assert.deepEqual(refused.queries(), []);
});

const docId = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;

/** A clock the case moves by hand, so a deadline passes without waiting. */
function clock(t: TestContext) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  return {
    pass(ms: number) {
      now += ms;
    },
  };
}

/** The statements of one ranked search of an edition that is not indexed. */
function onDemandDb(opts: {
  versions: { id: number; path: string; bytes: number; text: string }[];
  /** Absent when the search must end before it ranks. */
  scores?: Record<string, number>;
  whileDecoding?: () => void;
}) {
  // The scripted server holds the text of the bodies within the bound only.
  const readable = opts.versions.filter((v) => v.bytes < 64 * 1024 * 1024);
  return scriptedDatabase([
    editionCheck(ref),
    indexedEdition(ref, false),
    searchDeadline,
    liveDocuments(
      ref,
      opts.versions.map((v) => ({
        document_id: docId(v.id),
        version_id: docId(v.id),
        path: v.path,
        text_id: `text-${String(v.id)}`,
        byte_length: v.bytes,
      })),
      501,
    ),
    {
      ...indexedTexts(
        ref.collectionId,
        readable.map((v) => `text-${String(v.id)}`),
        [],
      ),
      answer: () => {
        opts.whileDecoding?.();
        // A read verifies indexed text against the body digest (DC-76).
        return readable.map((v) => ({
          text_id: `text-${String(v.id)}`,
          digest: createHash('sha256').update(v.text).digest('hex'),
          text: v.text,
        }));
      },
    },
    ...(opts.scores === undefined
      ? []
      : [
          ranking(
            'dragon',
            Object.entries(opts.scores).map(([id, score]) => ({
              id: docId(Number(id)),
              score: String(score),
              best_chunk: 0,
            })),
          ),
        ]),
  ]);
}

const onDemandVersions = [
  { id: 1, path: 'a', bytes: 20, text: 'intro\nthe dragon sleeps' },
  { id: 2, path: 'b', bytes: 20, text: 'dragon first' },
  { id: 3, path: 'c', bytes: 20, text: 'one\ntwo\ndragon' },
  {
    id: 4,
    path: 'd',
    bytes: 65 * 1024 * 1024,
    text: 'dragon beyond the byte bound',
  },
];
const scores = { 1: 0.5, 2: 0.5, 3: 0.9 };

test('DC-50 DC-52 DC-78 DC-89 on-demand ranked search: localized line, score/path/id order, cursor and incomplete on every page', async () => {
  const fake = onDemandDb({ versions: onDemandVersions, scores });
  const input = { ...content, query: 'dragon', limit: 2 };
  const first = await search.searchDocuments(fake.db, ref, input);
  assert.ok(first.kind === 'ok');
  assert.deepEqual(
    first.items.map((i) => i.path),
    ['c', 'a'],
    'score desc, then path C',
  );
  assert.deepEqual(
    first.items.map((i) => i.line),
    [3, 2],
    'line of the term, document-relative',
  );
  assert.equal(
    first.incomplete,
    true,
    'the 65 MiB body is beyond the prefix bound',
  );
  assert.ok(first.nextCursor !== undefined);
  const second = await search.searchDocuments(fake.db, ref, {
    ...input,
    cursor: first.nextCursor,
  });
  assert.ok(second.kind === 'ok');
  assert.deepEqual(
    second.items.map((i) => i.path),
    ['b'],
  );
  assert.equal(second.items[0]?.line, 1);
  assert.equal(second.nextCursor, undefined);
  assert.equal(second.incomplete, true, 'incomplete repeats on every page');
  assert.match(
    beginsOf(fake)[0]?.text ?? '',
    /isolation level repeatable read/i,
  );
});

test('DC-78 on-demand ranked search: a whole edition within the bounds is not incomplete', async (t) => {
  const time = clock(t);
  const fake = onDemandDb({
    versions: onDemandVersions.slice(0, 3),
    scores,
    whileDecoding: () => {
      time.pass(400);
    },
  });
  const result = await search.searchDocuments(fake.db, ref, {
    ...content,
    query: 'dragon',
  });
  assert.ok(result.kind === 'ok');
  assert.equal(result.items.length, 3);
  assert.equal('incomplete' in result, false);
  // The ranking runs under what is left of the budget.
  assert.deepEqual(
    fake
      .queries()
      .filter(({ text }) => text.includes('statement_timeout'))
      .map(({ values }) => values[0]),
    ['10000', '9600'],
  );
});

test('DC-78 DC-89 on-demand ranked search: the statement budget returns incomplete instead of ranking', async (t) => {
  const time = clock(t);
  const fake = onDemandDb({
    versions: onDemandVersions.slice(0, 3),
    whileDecoding: () => {
      time.pass(5);
    },
  });
  assert.deepEqual(
    await search.searchDocuments(fake.db, ref, {
      ...content,
      query: 'dragon',
      statementTimeoutMs: 5,
    }),
    { kind: 'ok', items: [], incomplete: true },
  );
});

test('DC-89 a budget already spent decodes nothing', async (t) => {
  const time = clock(t);
  const fake = scriptedDatabase([
    editionCheck(ref),
    indexedEdition(ref, false),
    searchDeadline,
    {
      ...liveDocuments(ref, [], 501),
      answer: () => {
        time.pass(5);
        return [
          {
            document_id: docId(1),
            version_id: docId(1),
            path: 'a',
            text_id: 'text-1',
            byte_length: 1,
          },
        ];
      },
    },
  ]);
  assert.deepEqual(
    await search.searchDocuments(fake.db, ref, {
      ...content,
      query: 'dragon',
      statementTimeoutMs: 5,
    }),
    { kind: 'ok', items: [], incomplete: true },
  );
});

const rankIn = (
  expected: ExpectedStatement[],
  bodies: { id: string; text: string }[],
  query: string,
) =>
  scriptedDatabase(expected).db.transaction((tx) =>
    search.rankWorkingBodies(tx, bodies, query),
  );

test('DC-59 a bad query or bad working texts are refused before SQL', async () => {
  assert.equal((await rankIn([], [], '-x')).kind, 'invalid-query');
  assert.deepEqual(await rankIn([], [{ id: 'a', text: 'a\0' }], 'x'), {
    kind: 'invalid-bodies',
    reason: 'nul',
  });
  assert.deepEqual(await rankIn([], [{ id: 'a', text: '' }], 'x'), {
    kind: 'ok',
    ranked: [],
  });
});

test('DC-59 working texts are ranked by score then id', async () => {
  const ok = await rankIn(
    [
      ranking('x', [
        { id: 'b', score: '0.2', best_chunk: 1 },
        { id: 'a', score: '0.2', best_chunk: 0 },
        { id: 'c', score: '0.9', best_chunk: 2 },
      ]),
    ],
    [{ id: 'a', text: 'x' }],
    'x',
  );
  assert.ok(ok.kind === 'ok');
  assert.deepEqual(
    ok.ranked.map((r) => r.id),
    ['c', 'a', 'b'],
  );
});

test('DC-59 the line is localized in a non-first best chunk (CRLF, astral, Unicode)', async () => {
  const text = `${'🚀 é line\r\n'.repeat(1000)}a dragon here\r\nend`;
  const chunks = workingChunkRows([{ id: 'w', text }]);
  assert.ok('chunks' in chunks);
  const best = must(chunks.chunks.get('w')).findIndex((c) =>
    c.includes('dragon'),
  );
  assert.ok(best >= 1, 'the term is past the first chunk');
  const rank = (query: string) =>
    rankIn(
      [ranking(query, [{ id: 'w', score: '0.5', best_chunk: best }])],
      [{ id: 'w', text }],
      query,
    );
  const found = await rank('Dragon');
  assert.ok(found.kind === 'ok');
  assert.deepEqual(found.ranked, [{ id: 'w', score: 0.5, line: 1001 }]);
  const none = await rank('castle');
  assert.ok(none.kind === 'ok');
  assert.equal(none.ranked[0]?.line, null);
});
