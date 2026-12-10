// WVW-02 native gate RET-Q3 (functional part): the 46-case lexical suite of
// retrieval/specimens/postgres-search.py ported to the product operations, plus websearch
// semantics on small and 8 MiB multi-chunk bodies, passage-level cases, ranking, metadata,
// masking, authorize-first, edition checks, history, working-body ranking and `line`.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Db } from '@offscreen/db';
import {
  applyBatch,
  documentHistory,
  rankWorkingBodies,
  searchDocuments,
  type EditionRef,
  type SearchItem,
} from '../../src/index.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  alice,
  authorizeProbe,
  byPathC,
  commit,
  commitMany,
  create,
  headEdition,
  newCollection,
  refOf,
  refusingAuthorize,
  runGrep,
} from '../fixtures/search.js';
import { chunkBounds } from '../../src/bodies.js';

let fx: CollectionsFixture;
let db: Db;
before(async () => {
  fx = await provision();
  db = fx.runtime;
  await setupLexical();
});
after(async () => {
  await fx?.cleanup();
});

const ok = async () => undefined;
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
  return searchDocuments(db, ref, {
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
  if (result.kind !== 'ok') {
    throw new Error('unreachable');
  }
  assert.equal(result.incomplete, undefined);
  assert.equal(result.nextCursor, undefined);
  return [...result.items];
}
const pathsOf = (list: readonly SearchItem[]) => list.map((i) => i.path);
const escapeRegex = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
    path: `generated/doc-${i}.md`,
    body: `Record ${i} ${Array.from({ length: 12 }, (_, j) => `${TEMPLATES[(i * 13 + j * 7 + j * j) % 8]}folio ${(i * 17 + j * 11) % 257}`).join(' ')}`,
  }));

let W: string, B: string, H: string;
const keyOfId = new Map<string, string>(); // documentId -> key
const idOfKey = new Map<string, string>();
const keyOfPath = new Map<string, string>();
const refs: Record<string, EditionRef[]> = {};
const writerBodies: {
  key: string;
  coll: string;
  edition: number;
  body: string;
  path: string;
  documentId: string;
}[] = [];

async function setupLexical() {
  W = await newCollection(db, 'lex-W');
  B = await newCollection(db, 'lex-B');
  H = await newCollection(db, 'lex-H');
  const reg = (
    coll: string,
    edition: number,
    r: { changed: readonly { documentId: string; path: string }[] },
  ) => {
    for (const c of r.changed) {
      const spec = Object.values(SPEC).find((s) => s.path === c.path);
      if (spec) {
        keyOfId.set(c.documentId, spec.key);
        idOfKey.set(spec.key, c.documentId);
        keyOfPath.set(c.path, spec.key);
        writerBodies.push({
          key: spec.key,
          coll,
          edition,
          body: spec.body,
          path: c.path,
          documentId: c.documentId,
        });
      }
    }
  };
  // Edition 1 of W: the old Mara and a document removed at edition 2.
  const w1 = await commit(db, W, [
    create(SPEC.w1.path, SPEC.w1.body),
    create(SPEC.removed.path, SPEC.removed.body),
  ]);
  reg('W', 1, w1);
  const mara = w1.changed.find((c) => c.path === SPEC.w1.path)!;
  const removed = w1.changed.find((c) => c.path === SPEC.removed.path)!;
  const w2 = await commit(db, W, [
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
  await commitMany(db, W, generated(600));
  // B: edition 1 holds the old chart and the long book; edition 2 the changed chart.
  const b1 = await commit(db, B, [
    create(SPEC.chart1.path, SPEC.chart1.body),
    create(SPEC.long.path, SPEC.long.body),
  ]);
  reg('B', 1, b1);
  const chart = b1.changed.find((c) => c.path === SPEC.chart1.path)!;
  const b2 = await commit(db, B, [
    {
      kind: 'update',
      documentId: chart.documentId,
      expectedVersionId: chart.versionId,
      path: SPEC.chart2.path,
      body: SPEC.chart2.body,
    },
  ]);
  reg('B', 2, b2);
  const h1 = await commit(db, H, [create(SPEC.hidden.path, SPEC.hidden.body)]);
  reg('H', 1, h1);
  // W has later generated editions; the specimen's writer scope is W@2 (generated docs are
  // created after edition 2 and are filtered by scope ref below through W3).
  refs.writer = [refOf(W, 2), refOf(B, 1)];
  refs.player = [refOf(W, 2)];
  refs.history = [refOf(W, 1)];
  refs.ordinary = [refOf(B, 2)];
  refs.other = [refOf(H, 1)];
}

const keysOf = (list: readonly SearchItem[]) =>
  [
    ...new Set(list.map((i) => keyOfId.get(i.documentId) ?? `?${i.path}`)),
  ].sort();
const sc = (scope: string) => refs[scope] as EditionRef[];
const collOf = (r: EditionRef) =>
  r.collectionId === W ? 'W' : r.collectionId === B ? 'B' : 'H';

/** The specimen's JavaScript scan (strpos): which keys' bodies at the scope contain the query. */
function scanKeys(
  scope: string,
  query: string,
  masked: Set<string> = new Set(),
): string[] {
  const found = new Set<string>();
  for (const ref of sc(scope)) {
    for (const row of writerBodies) {
      if (row.coll !== collOf(ref)) {
        continue;
      }
      // live at edition: the row is the version opened at row.edition; it ends at the next version of its key.
      const next = writerBodies
        .filter(
          (o) =>
            o.key === row.key && o.coll === row.coll && o.edition > row.edition,
        )
        .map((o) => o.edition);
      const end = next.length > 0 ? Math.min(...next) : Infinity;
      const removedAt = row.key === 'removed' ? 2 : Infinity;
      if (
        row.edition <= ref.edition &&
        ref.edition < Math.min(end, removedAt) &&
        !masked.has(row.documentId) &&
        row.body.includes(query)
      ) {
        found.add(row.key);
      }
    }
  }
  return [...found].sort();
}

async function grepKeys(
  scope: string,
  query: string,
  masked: Set<string> = new Set(),
): Promise<string[]> {
  const found = new Set<string>();
  for (const ref of sc(scope)) {
    const r = await runGrep(db, ref, {
      pattern: escapeRegex(query),
      path: '',
      caseSensitive: true,
      maskedDocumentIds: masked,
    });
    for (const f of r.results) {
      found.add(keyOfPath.get(f.path) ?? `gen:${f.path}`);
    }
  }
  return [...found].sort();
}

const ported: string[] = [];
const port = (n: number, label: string, body: () => Promise<void> | void) =>
  test(`RET-Q3 case ${String(n).padStart(2, '0')} ${label}`, async () => {
    await body();
    ported.push(`${n}`);
  });

describe('46-case port', () => {
  const exact: [string, string, string[]][] = [
    ['writer', 'Old Beacon', []],
    ['history', 'Old Beacon', ['m']],
    ['writer', 'amber compass', ['chart']],
    ['ordinary', 'amber compass', []],
    ['ordinary', 'silver compass', ['chart']],
    ['writer', 'silver compass', []],
    ['writer', 'tideglass', ['plan']],
    ['player', 'tideglass', []],
    ['other', 'tideglass', ['hidden']],
    ['writer', 'retiredbeacon', []],
    ['history', 'retiredbeacon', ['removed']],
    ['writer', '100%_\\literal', ['unicode']],
    // The specimen queries the CRLF-terminated phrase; grep is line-based, so the line-1 text
    // (the `\r` stays in the line) is the equivalent literal.
    ['writer', '🚀 é', ['unicode']],
    ['writer', 'é', []],
  ];
  // The player scope is the writer scope with the private document masked.
  const maskFor = (scope: string) =>
    scope === 'player'
      ? new Set([idOfKey.get('plan') as string])
      : new Set<string>();
  let n = 0;
  for (const [scope, query, want] of exact) {
    const label = `${scope} ${JSON.stringify(query)}`;
    port(++n, `scan ${label}`, () =>
      assert.deepEqual(scanKeys(scope, query, maskFor(scope)), want),
    );
    port(++n, `grep (trigram narrowing) ${label}`, async () =>
      assert.deepEqual(await grepKeys(scope, query, maskFor(scope)), want),
    );
  }
  port(++n, 'one stored body shared by two exact versions', async () => {
    const { rows } = await db.execute<{ n: string }>(
      sql`select count(*) as n from collection_document_version v where v.body_sha256 = ${createHash('sha256').update(SPEC.chart1.body).digest('hex')}`,
    );
    assert.equal(Number(rows[0]?.n), 1);
    // a rename-only edit points at the same stored body: no new body row.
    const id = await newCollection(db, 'shared');
    const c1 = await commit(db, id, [create('s/one.md', 'shared body text')]);
    const v = c1.changed[0]!;
    await commit(db, id, [
      {
        kind: 'rename',
        documentId: v.documentId,
        expectedVersionId: v.versionId,
        path: 's/two.md',
      },
    ]);
    const shared = await db.execute<{ n: string }>(
      sql`select count(*) as n from collection_document_version where collection_id = ${id}::uuid and body_sha256 = ${createHash('sha256').update('shared body text').digest('hex')}`,
    );
    assert.equal(Number(shared.rows[0]?.n), 2);
    const bodies = await db.execute<{ n: string }>(
      sql`select count(*) as n from collection_content where collection_id = ${id}::uuid and digest = ${createHash('sha256').update('shared body text').digest('hex')}`,
    );
    assert.equal(Number(bodies.rows[0]?.n), 1);
  });
  port(
    ++n,
    'distant AND within one body: found when in one chunk, documented miss across chunks (passage level)',
    async () => {
      const list = await items(refOf(W, 2), 'Mara lighthouse');
      assert.deepEqual(keysOf(list), ['m']);
      assert.equal(keysOf(list).includes('distant'), false);
    },
  );
  port(
    ++n,
    'passage-local distant AND misses the whole-document match that grep still finds',
    async () => {
      assert.equal(
        (await items(refOf(W, 2), 'Mara lighthouse')).some(
          (i) => i.path === SPEC.distant.path,
        ),
        false,
      );
      const r = await runGrep(db, refOf(W, 2), {
        pattern: 'Mara.*lighthouse',
        path: 'manuscript',
        caseSensitive: true,
      });
      assert.deepEqual(
        r.results.map((x) => x.path),
        ['manuscript/distant.md'],
      );
      const ranked = await db.transaction((tx) =>
        rankWorkingBodies(
          tx,
          [{ id: 'd', text: SPEC.distant.body }],
          'Mara lighthouse',
        ),
      );
      assert.deepEqual(ranked, { kind: 'ok', ranked: [] });
    },
  );
  port(
    ++n,
    'negation excludes a document when the excluded term is in the same chunk',
    async () => {
      const list = await items(refOf(W, 2), 'Mara -captain');
      assert.equal(keysOf(list).includes('captain'), false);
      assert.deepEqual(keysOf(list), ['distant', 'm', 'traitor']);
    },
  );
  port(
    ++n,
    'passage-local negation admits a document whose excluded term is in another chunk (documented)',
    async () => {
      assert.equal(
        keysOf(await items(refOf(W, 2), 'Mara -traitor')).includes('traitor'),
        true,
      );
    },
  );
  port(
    ++n,
    'tail phrase available through exact literal (and through passage FTS)',
    async () => {
      assert.deepEqual(await grepKeys('writer', 'tailclue covenant'), ['long']);
      assert.deepEqual(
        keysOf(await items(refOf(B, 1), '"tailclue covenant"')),
        ['long'],
      );
    },
  );
  // Derived search text exists for the open versions (and for eager indexed editions); older
  // editions are searched on demand, so coverage is asserted over the head only.
  const coverage = async (collectionId: string) => {
    const { rows } = await db.execute<{ n: string }>(sql`
      select count(*) as n from collection_document_version v
      left join collection_search_chunk c on c.collection_id = v.collection_id and c.digest = v.body_sha256
      where v.collection_id = ${collectionId}::uuid and v.to_edition is null and c.digest is null`);
    return Number(rows[0]?.n);
  };
  port(++n, 'initial eligible coverage complete', async () => {
    for (const id of [W, B, H]) {
      assert.equal(await coverage(id), 0);
    }
  });
  port(
    ++n,
    'a failed edit (rollback) leaves bodies and chunks unchanged',
    async () => {
      const count = async () =>
        Number(
          (
            await db.execute<{ n: string }>(
              sql`select (select count(*) from collection_content) + (select count(*) from collection_search_chunk) as n`,
            )
          ).rows[0]?.n,
        );
      const before = await count();
      const stale = await applyBatch(db, alice, {
        collectionId: W,
        operationId: randomUUID(),
        baseEdition: await headEdition(db, W),
        changes: [
          create('rollback/new.md', 'rollback-marker body'),
          {
            kind: 'remove',
            documentId: randomUUID(),
            expectedVersionId: randomUUID(),
          },
        ],
      });
      assert.equal(stale.kind, 'conflict');
      assert.equal(await count(), before);
      assert.equal(await coverage(W), 0);
    },
  );
  port(
    ++n,
    'missing derived coverage is distinguishable from no matches',
    async () => {
      const client = new Client({ connectionString: fx.migratorUrl });
      await client.connect();
      try {
        await client.query('BEGIN');
        const sha = createHash('sha256').update(SPEC.w1b.body).digest('hex');
        await client.query(
          'DELETE FROM collection_search_chunk WHERE collection_id = $1 AND digest = $2',
          [W, sha],
        );
        const { rows } = await client.query(
          `
        select count(*)::int as n from collection_document_version v
        left join collection_search_chunk c on c.collection_id = v.collection_id and c.digest = v.body_sha256
        where v.collection_id = $1 and v.to_edition is null and c.digest is null`,
          [W],
        );
        await client.query('ROLLBACK');
        assert.equal(rows[0].n, 1);
      } finally {
        await client.end();
      }
      assert.equal(await coverage(W), 0);
    },
  );
  port(
    ++n,
    'overlay: masked bases leave results, working text ranks, an unrelated attempt is not an input',
    async () => {
      const captain = idOfKey.get('captain') as string;
      const deleted = idOfKey.get('deleted') as string;
      const base = keysOf(await items(refOf(W, 2), 'captain'));
      assert.deepEqual(base, ['captain', 'sister']);
      const masked = keysOf(
        await items(refOf(W, 2), 'captain', new Set([captain, deleted])),
      );
      assert.deepEqual(masked, ['sister']);
      const ranked = await db.transaction((tx) =>
        rankWorkingBodies(
          tx,
          [
            { id: captain, text: 'Mara trusts the captain.' },
            { id: 'new', text: 'Fresh private draft.' },
          ],
          'captain',
        ),
      );
      assert.ok(ranked.kind === 'ok');
      assert.deepEqual(
        ranked.ranked.map((r) => r.id),
        [captain],
      );
      const draft = await db.transaction((tx) =>
        rankWorkingBodies(
          tx,
          [{ id: 'new', text: 'Fresh private draft.' }],
          'draft',
        ),
      );
      assert.ok(draft.kind === 'ok' && draft.ranked[0]?.id === 'new');
    },
  );
  port(
    ++n,
    'explicit committed view retains the original deleted candidate',
    async () => {
      assert.deepEqual(
        await grepKeys('writer', 'The existing file will be deleted.'),
        ['deleted'],
      );
      assert.deepEqual(
        await grepKeys(
          'writer',
          'The existing file will be deleted.',
          new Set([idOfKey.get('deleted') as string]),
        ),
        [],
      );
    },
  );
  port(
    ++n,
    'a failed publication leaves no prepared body behind (before indexes)',
    async () => {
      const rolled = await db.execute<{ n: string }>(
        sql`select count(*) as n from collection_search_text where text like 'rollback-marker%'`,
      );
      assert.equal(Number(rolled.rows[0]?.n), 0);
    },
  );
  const trigram: [string, string][] = [
    ['rare', 'amber compass'],
    ['common', 'harbor'],
    ['short', 'a'],
  ];
  for (const [name, q] of trigram) {
    port(++n, `trigram equivalence ${name}`, async () => {
      const r = await runGrep(db, refOf(W, 5), {
        pattern: escapeRegex(q),
        path: '',
        caseSensitive: true,
        maxTotalMatches: 1_000_000,
        maxCountPerFile: 1,
      });
      const bodies = new Map<string, string>(
        generated(600).map((d) => [d.path, d.body]),
      );
      for (const s of Object.values(SPEC)) {
        if (!bodies.has(s.path)) {
          bodies.set(s.path, s.body);
        }
      }
      // W@5 holds the writer documents of edition 2 plus the generated ones; the specimen's
      // scan is the JavaScript includes over the same live set.
      const live = new Set(
        [
          SPEC.w1b,
          SPEC.plan,
          SPEC.distant,
          SPEC.unicode,
          SPEC.traitor,
          SPEC.multi,
          SPEC.sister,
          SPEC.captain,
          SPEC.renamed,
          SPEC.deleted,
        ].map((s) => s.path),
      );
      for (const d of generated(600)) {
        live.add(d.path);
      }
      const expected = [...live]
        .filter((p) => (bodies.get(p) as string).includes(q))
        .sort(byPathC);
      assert.deepEqual(
        r.results.map((x) => x.path),
        expected,
      );
      assert.ok(
        name === 'rare' ? expected.length === 0 : expected.length > 100,
      );
    });
  }
  port(
    ++n,
    'a failed publication leaves no prepared body behind (after indexes)',
    async () => {
      const rolled = await db.execute<{ n: string }>(
        sql`select count(*) as n from collection_search_text where text like 'rollback-marker%'`,
      );
      assert.equal(Number(rolled.rows[0]?.n), 0);
    },
  );
  port(
    ++n,
    'foreign higher-score addition cannot alter visible ranked results',
    async () => {
      const before = await items(refOf(W, 2), 'Mara lighthouse');
      await commit(db, H, [
        create('other/new.md', 'Mara lighthouse Mara lighthouse'),
      ]);
      assert.deepEqual(await items(refOf(W, 2), 'Mara lighthouse'), before);
      assert.deepEqual(keysOf(await items(refOf(H, 1), 'Mara lighthouse')), [
        'hidden',
      ]);
    },
  );
  port(++n, 'foreign insert cannot alter writer coverage', async () => {
    assert.equal(await coverage(W), 0);
  });
  test('RET-Q3 the port holds exactly 46 cases', () => {
    assert.equal(n, 46);
    assert.equal(ported.length, 46);
  });
});

describe('specimen quality questions under passage-level semantics', () => {
  const cases: [string, string[], string[]][] = [
    ['Mara lighthouse', ['m'], ['distant']],
    ['tideglass', ['plan'], []],
    ['amber compass', ['chart'], []],
    ['Vilniaus gatvės', ['multi'], []],
    ['Русский маяк', ['multi'], []],
    ['familial obligation', [], ['sister']],
  ];
  for (const [query, expected, documentedMiss] of cases) {
    test(`RET-Q3 recall: ${query}`, async () => {
      const got = new Set<string>();
      for (const ref of sc('writer')) {
        for (const k of keysOf(await items(ref, query))) {
          got.add(k);
        }
      }
      for (const k of expected) {
        assert.ok(got.has(k), `${query}: expected ${k}, got ${[...got]}`);
      }
      for (const k of documentedMiss) {
        assert.equal(got.has(k), false, `${query}: documented miss ${k}`);
      }
    });
  }
});

// ======================================================================= websearch semantics

describe('websearch semantics on a small body and an 8 MiB multi-chunk body', () => {
  let S: string;
  let big: { ref: EditionRef; id: string; text: string };
  const small: [string, string][] = [
    ['s/1.md', 'alpha beta gamma'],
    ['s/2.md', 'alpha delta'],
    ['s/3.md', 'beta epsilon alpha'],
    ['s/4.md', 'gamma only'],
    ['s/5.md', 'a red apple pie'],
    ['s/6.md', 'apple red pie'],
  ];
  const WORD = 7;
  const vocabulary = Array.from(
    { length: 1500 },
    (_, i) =>
      `w${[4, 3, 2, 1, 0].map((k) => String.fromCharCode(97 + (Math.floor(i / 26 ** k) % 26))).join('')}x`,
  );
  before(async () => {
    S = await newCollection(db, 'websearch');
    const total = 1_048_000;
    const words = Array.from(
      { length: total },
      (_, i) => vocabulary[(i * 7919 + (i >> 5)) % vocabulary.length] as string,
    );
    assert.ok(words.every((w) => w.length === WORD));
    const cut = (text: string) => chunkBounds(text);
    const filler = words.join(' ');
    const bounds = cut(filler);
    assert.ok(bounds.length > 1500, `${bounds.length} chunks`);
    const startWord = (k: number) =>
      (bounds[k] as { startCp: number }).startCp / (WORD + 1);
    const put = (index: number, probe: string) => {
      words[index] = probe.padEnd(WORD, ' ');
    };
    put(startWord(3) + 5, 'dragon');
    put(startWord(1800) + 5, 'castle');
    put(startWord(1000) + 5, 'amber');
    put(startWord(1000) + 25, 'lantern');
    put(startWord(1500) + 7, 'ancient');
    put(startWord(1500) + 8, 'citadel');
    const boundary = (bounds[2000] as { endCp: number }).endCp / (WORD + 1);
    put(boundary - 1, 'frosted');
    put(boundary, 'harbors');
    const text = words.join(' ');
    assert.deepEqual(
      cut(text),
      bounds,
      'probe words must not move any chunk boundary',
    );
    assert.ok(Buffer.byteLength(text) <= 8_388_608);
    const c = await commit(db, S, [
      ...small.map(([p, b]) => create(p, b)),
      create('big.md', text),
      create('s/7.md', 'frosted harbors in one chunk'),
    ]);
    big = {
      ref: refOf(S, c.edition),
      id: c.changed.find((x) => x.path === 'big.md')!.documentId,
      text,
    };
  });
  const names = async (query: string) =>
    pathsOf(await items(big.ref, query)).sort();

  test('small body: AND, OR, phrase and -term (PostgreSQL websearch)', async () => {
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
  test('invalid queries are refused before any data read', async () => {
    for (const [query, reason] of [
      ['', 'empty'],
      ['   ', 'empty'],
      ['-alpha', 'no-positive-terms'],
      ['x'.repeat(1001), 'too-long'],
      ['a\0b', 'nul'],
    ] as const) {
      assert.deepEqual(await search(big.ref, query), {
        kind: 'invalid-query',
        reason,
      });
    }
  });
  test('8 MiB body: AND, OR, phrase and -term, passage level', async () => {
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
  test('a phrase spanning a chunk boundary is a documented miss while grep finds it', async () => {
    assert.deepEqual(await names('"frosted harbors"'), ['s/7.md']);
    const r = await runGrep(db, big.ref, {
      pattern: 'frosted harbors',
      path: '',
      caseSensitive: true,
    });
    assert.deepEqual(
      r.results.map((x) => [x.path, x.matches.length]),
      [
        ['big.md', 1],
        ['s/7.md', 1],
      ],
    );
    assert.equal(r.results[0]?.matches[0]?.line, 1);
    // each word alone is found: only the adjacency is lost.
    assert.deepEqual(await names('frosted harbors'), ['s/7.md']);
    assert.deepEqual(await names('frosted OR harbors'), ['big.md', 's/7.md']);
  });
  test('line of an 8 MiB single-line body is 1; localization finds the term in the best chunk', async () => {
    const list = await items(big.ref, 'castle');
    assert.deepEqual(
      list.map((i) => [i.path, i.line]),
      [['big.md', 1]],
    );
  });
  test('rankWorkingBodies on the 8 MiB working text equals the stored-chunk ranking and locator', async () => {
    const sha = createHash('sha256').update(big.text).digest('hex');
    for (const query of [
      'dragon',
      'dragon castle',
      'dragon -castle',
      'dragon OR castle',
      '"ancient citadel"',
      '"frosted harbors"',
      'amber -lantern',
    ]) {
      const stored = await db.execute<{ score: string }>(sql`
        with q as (select websearch_to_tsquery('simple', ${query}) as tsq)
        select max(ts_rank(c.tsv, q.tsq))::text as score
        from collection_search_chunk c cross join q
        where c.collection_id = ${big.ref.collectionId}::uuid and c.digest = ${sha} and c.tsv @@ q.tsq
        having count(*) > 0`);
      const indexed = await items(big.ref, query);
      const working = await db.transaction((tx) =>
        rankWorkingBodies(tx, [{ id: 'b', text: big.text }], query),
      );
      assert.ok(working.kind === 'ok');
      assert.deepEqual(
        working.ranked.map((r) => r.score),
        stored.rows.map((r) => Number(r.score)),
        query,
      );
      assert.deepEqual(
        working.ranked.map((r) => [r.score, r.line]),
        indexed
          .filter((i) => i.documentId === big.id)
          .map((i) => [i.score, i.line]),
        `${query}: score and line equal the indexed search`,
      );
    }
  });
  test('rankWorkingBodies equals the stored ranking on small bodies, in one call', async () => {
    const texts = small.map(([, b], i) => ({ id: `t${i}`, text: b }));
    for (const query of [
      'alpha',
      'alpha beta',
      'alpha OR gamma',
      '"red apple"',
      'alpha -beta',
    ]) {
      const working = await db.transaction((tx) =>
        rankWorkingBodies(tx, texts, query),
      );
      assert.ok(working.kind === 'ok');
      const stored = await db.execute<{ id: string; score: string }>(sql`
        select v.path as id, max(ts_rank(c.tsv, websearch_to_tsquery('simple', ${query})))::text as score
        from collection_document_version v join collection_search_chunk c on c.collection_id = v.collection_id and c.digest = v.body_sha256
        where v.collection_id = ${S}::uuid and v.path like 's/_.md' and v.to_edition is null
          and c.tsv @@ websearch_to_tsquery('simple', ${query}) group by v.path`);
      const byText = new Map(stored.rows.map((r) => [r.id, Number(r.score)]));
      const expected = new Map(
        working.ranked.map((r) => [small[Number(r.id.slice(1))]![0], r.score]),
      );
      assert.deepEqual(
        [...expected].sort(),
        [...byText].filter(([p]) => p !== 's/7.md').sort(),
        query,
      );
    }
  });
  test('statement timeout yields incomplete, never a rollback or a silent miss', async () => {
    const common = vocabulary[0] as string;
    const result = await searchDocuments(db, big.ref, {
      query: common,
      mode: 'content',
      limit: 10,
      authorize: ok,
      statementTimeoutMs: 1,
    });
    assert.ok(result.kind === 'ok');
    // either the planner was fast enough (then complete) or the bound is reported
    if (result.incomplete) {
      assert.deepEqual(result.items, []);
    } else {
      assert.ok(result.items.length > 0);
    }
    console.log(
      `RET-Q3 timeout probe: incomplete=${result.incomplete === true}`,
    );
  });
});

// ======================================================================= ranking

describe('ranking order and keyset cursor', () => {
  let R: string;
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
    R = await newCollection(db, 'ranking');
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
      R,
      (
        await commit(
          db,
          R,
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
      from collection_document_version v join collection_search_chunk c on c.collection_id = v.collection_id and c.digest = v.body_sha256
      where v.collection_id = ${R}::uuid and v.to_edition is null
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
  test('score descending, then path in C collation; ties exist', async () => {
    const want = await expectedOrder('beacon');
    assert.ok(new Set(want.map((w) => w.score)).size >= 2);
    assert.ok(
      want.filter((w) => w.score === want.at(-2)?.score).length >= 5,
      'a tie group exists',
    );
    const got = await items(ref, 'beacon');
    assert.deepEqual(
      got.map((i) => i.documentId),
      want.map((w) => w.id),
    );
    // C collation: uppercase before lowercase, `~` last, é after ASCII.
    const tied = got
      .filter(
        (i) =>
          i.path.startsWith('r/') &&
          !i.path.includes('hi-') &&
          i.path !== 'r/lo.md',
      )
      .map((i) => i.path);
    assert.deepEqual(tied, [...tied].sort(byPathC));
    assert.ok(
      tied.indexOf('r/A.md') < tied.indexOf('r/B.md') &&
        tied.indexOf('r/B.md') < tied.indexOf('r/_u.md'),
    );
    assert.ok(tied.indexOf('r/~t.md') < tied.indexOf('r/é.md'));
  });
  test('keyset cursor continuity across tied scores for every page size', async () => {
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
      assert.deepEqual(seen, want, `limit ${limit}`);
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
  test('masking applies before ranking and limit', async () => {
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
  let M: string;
  let ref: EditionRef;
  before(async () => {
    M = await newCollection(db, 'metadata');
    const c = await commit(db, M, [
      create('notes/a_b.md', 'x', { title: 'Plain' }),
      create('notes/axb.md', 'x', { title: 'Other' }),
      create('notes/c.md', 'x', { title: '100% done' }),
      create('notes/d.md', 'x', { title: 'Back\\slash' }),
      create('notes/e.md', 'x', { title: 'Zed', labels: ['50%_off', 'Alpha'] }),
      create('notes/f.md', 'beacon in the body only', { title: 'ABC' }),
      create('notes/Abc.md', 'x', { title: 'abc' }),
    ]);
    ref = refOf(M, c.edition);
  });
  const meta = async (query: string) => {
    const r = await search(ref, query, { mode: 'metadata' });
    assert.ok(r.kind === 'ok', JSON.stringify(r));
    assert.ok(r.items.every((i) => i.line === null));
    return pathsOf(r.items);
  };
  test('LIKE metacharacters are literal', async () => {
    assert.deepEqual(await meta('a_b'), ['notes/a_b.md']);
    assert.deepEqual(await meta('_'), ['notes/a_b.md', 'notes/e.md']);
    assert.deepEqual(await meta('%'), ['notes/c.md', 'notes/e.md']);
    assert.deepEqual(await meta('50%_off'), ['notes/e.md']);
    assert.deepEqual(await meta('k\\s'), ['notes/d.md']);
    assert.deepEqual(await meta('\\'), ['notes/d.md']);
  });
  test('path, title and label fields are each searched; body is not; case-sensitive', async () => {
    assert.deepEqual(await meta('Plain'), ['notes/a_b.md']);
    assert.deepEqual(await meta('Alpha'), ['notes/e.md']);
    assert.deepEqual(await meta('notes/axb'), ['notes/axb.md']);
    assert.deepEqual(await meta('beacon'), []);
    assert.deepEqual(await meta('ABC'), ['notes/f.md']);
    assert.deepEqual(await meta('abc'), ['notes/Abc.md']);
    assert.deepEqual(await meta('alpha'), []);
  });
  test('ordered by path (C), cursor continuity, masking', async () => {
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
      masked: new Set([first.items[0]!.documentId]),
      limit: 100,
    });
    assert.ok(masked.kind === 'ok');
    assert.deepEqual(pathsOf(masked.items), all.slice(1));
  });
});

// ======================================================================= authorize, editions, history

describe('masked ids are case-insensitive UUIDs', () => {
  test('an upper-case masked UUID is excluded from search and history; a non-UUID id is refused', async () => {
    const ref = refOf(W, 2);
    const id = idOfKey.get('m') as string;
    const all = await items(ref, 'Mara');
    assert.ok(all.some((i) => i.documentId === id));
    for (const mode of ['content', 'metadata'] as const) {
      const query =
        mode === 'content'
          ? 'Mara'
          : (all.find((i) => i.documentId === id) as SearchItem).path;
      const r = await search(ref, query, {
        mode,
        masked: new Set([id.toUpperCase()]),
      });
      assert.equal(r.kind, 'ok');
      if (r.kind === 'ok') {
        assert.equal(
          r.items.some((i) => i.documentId === id),
          false,
          mode,
        );
      }
    }
    assert.deepEqual(await search(ref, 'Mara', { masked: new Set(['nope']) }), {
      kind: 'invalid-query',
      reason: 'invalid-masked-id',
    });
    assert.deepEqual(
      await documentHistory(db, ref, id, {
        authorize: ok,
        maskedDocumentIds: new Set([id.toUpperCase()]),
      }),
      { kind: 'not-available' },
    );
  });
});

describe('authorize first, nonexistent and future editions', () => {
  test('search and history run authorize once, in their own transaction, and refuse on throw', async () => {
    const probe = authorizeProbe();
    const ref = refOf(W, 2);
    await searchDocuments(db, ref, {
      query: 'Mara',
      mode: 'content',
      limit: 5,
      authorize: probe.authorize,
    });
    await searchDocuments(db, ref, {
      query: 'notes',
      mode: 'metadata',
      limit: 5,
      authorize: probe.authorize,
    });
    await documentHistory(db, ref, idOfKey.get('m') as string, {
      authorize: probe.authorize,
    });
    assert.equal(probe.calls, 3);
    for (const run of [
      () =>
        searchDocuments(db, ref, {
          query: 'Mara',
          mode: 'content',
          limit: 5,
          authorize: refusingAuthorize,
        }),
      () =>
        searchDocuments(db, refOf(W, 99), {
          query: 'Mara',
          mode: 'content',
          limit: 5,
          authorize: refusingAuthorize,
        }),
      () =>
        searchDocuments(db, ref, {
          query: 'a',
          mode: 'metadata',
          limit: 5,
          authorize: refusingAuthorize,
        }),
      () =>
        documentHistory(db, ref, idOfKey.get('m') as string, {
          authorize: refusingAuthorize,
        }),
    ]) {
      await assert.rejects(run(), /not authorized/);
    }
  });
  test('a nonexistent or future edition is not-available for search and history, never current content', async () => {
    const head = await commit(db, await newCollection(db, 'future'), [
      create('f.md', 'futureword'),
    ]);
    const id = head.changed[0]!.documentId;
    const coll = (
      await db.execute<{ c: string }>(
        sql`select collection_id::text as c from collection_document_version where document_id = ${id}::uuid`,
      )
    ).rows[0]!.c;
    for (const edition of [head.edition + 1, 1000]) {
      assert.deepEqual(
        await search(refOf(coll, edition), 'futureword'),
        { kind: 'not-available' },
        `content @${edition}`,
      );
      assert.deepEqual(
        await search(refOf(coll, edition), 'f.md', { mode: 'metadata' }),
        { kind: 'not-available' },
      );
      assert.deepEqual(
        await documentHistory(db, refOf(coll, edition), id, { authorize: ok }),
        { kind: 'not-available' },
      );
    }
    assert.deepEqual(await search(refOf(randomUUID(), 1), 'x'), {
      kind: 'not-available',
    });
  });
  test('documentHistory lists versions up to the scope edition, newest first, keyset paged', async () => {
    const Hh = await newCollection(db, 'history');
    const e1 = await commit(db, Hh, [
      create('h.md', 'v1'),
      create('other.md', 'o1'),
    ]);
    const d = e1.changed.find((c) => c.path === 'h.md')!;
    const e2 = await commit(db, Hh, [
      {
        kind: 'update',
        documentId: d.documentId,
        expectedVersionId: d.versionId,
        body: 'v2',
      },
    ]);
    const e3 = await commit(db, Hh, [
      {
        kind: 'rename',
        documentId: d.documentId,
        expectedVersionId: e2.changed[0]!.versionId,
        path: 'h2.md',
      },
    ]);
    const e4 = await commit(db, Hh, [
      {
        kind: 'update',
        documentId: d.documentId,
        expectedVersionId: e3.changed[0]!.versionId,
        body: 'v4',
      },
    ]);
    const hist = async (
      edition: number,
      options: { beforeEdition?: number; limit?: number } = {},
    ) => {
      const r = await documentHistory(db, refOf(Hh, edition), d.documentId, {
        authorize: ok,
        ...options,
      });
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
      await documentHistory(db, refOf(Hh, 5), d.documentId, { authorize: ok }),
      { kind: 'not-available' },
    );
    assert.deepEqual(
      await documentHistory(db, refOf(Hh, 4), 'not-a-uuid', { authorize: ok }),
      { kind: 'not-available' },
    );
    assert.deepEqual(
      await documentHistory(db, refOf(Hh, 4), d.documentId, {
        authorize: ok,
        beforeEdition: 0,
      }),
      { kind: 'invalid-cursor' },
    );
    // a document of another collection has no versions here
    assert.deepEqual(
      await documentHistory(db, refOf(Hh, 4), idOfKey.get('m') as string, {
        authorize: ok,
      }),
      { kind: 'ok', versions: [] },
    );
  });
});

// ======================================================================= line

describe('line correctness', () => {
  let L: string;
  let ref: EditionRef;
  const para = (tag: string, n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `${tag} filler line ${i} with 🚀 text and some padding words here`,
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
    L = await newCollection(db, 'lines');
    ref = refOf(
      L,
      (
        await commit(db, L, [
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
  test('single chunk: first positive term, case-insensitive, after astral characters and CRLF', async () => {
    assert.equal(
      await line('dragon', 'l/single.md'),
      expected(single, /dragon/i),
    );
    // the emoji are not tokens, so "third dragon" is adjacent for the text search
    assert.equal(await line('"third dragon"', 'l/single.md'), 4);
    assert.equal(await line('needle', 'l/crlf.md'), 3);
  });
  test('multi chunk: the line is document-relative, not chunk-relative', async () => {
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
  test('a first positive term absent from the best chunk gives a document lead (null)', async () => {
    assert.equal(await line('absentterm OR zzterm', 'l/multi.md'), null);
  });
});
