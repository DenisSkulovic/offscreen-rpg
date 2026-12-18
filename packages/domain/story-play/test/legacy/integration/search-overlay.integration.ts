// WVW-07 T05 acceptance: `search_documents` over the working overlay on a native database. A new
// working file, an edited base document (found by working text only) and a removed base document.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { and, eq, inArray } from 'drizzle-orm';
import type { SearchItem } from '@offscreen/document-collections';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import { applyBatch } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { CorruptContentError } from '@offscreen/text-versioning';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { workingFile } from '../../../src/legacy/db/tables/index.js';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import { readContentTexts } from '../../../src/legacy/content/read.js';
import {
  createOverlaySearch,
  createSettledSearch,
  type OverlaySearchHostOptions,
} from '../../../src/legacy/writing/retrieval/search.js';
import {
  bounded,
  effectsFor,
  grepInvocation,
  headRow,
  identityOf,
  openWorking,
  queryRows,
  replaceExecutor,
  sha256,
  withMigrator,
  withSuperuser,
  type WorkingHarness,
} from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx.cleanup();
});

/** `afterMasks` is the barrier: it runs once the search's snapshot holds the masked ids. */
const optionsOf = (
  h: WorkingHarness,
  afterMasks: () => Promise<void> = () => Promise.resolve(),
  identity = identityOf(h),
): OverlaySearchHostOptions => ({
  db: fx.runtime,
  edition: { collectionId: h.base.collectionId, edition: h.base.edition },
  identity,
  setId: h.setId,
  // The barrier waits on another connection, so the operation deadline is not under test.
  deadlineMs: 60_000,
  maskedIds: async (tx) => {
    const ids = new Set(
      (
        await tx
          .select({ id: workingFile.documentId })
          .from(workingFile)
          .where(
            and(
              eq(workingFile.workingSetId, h.setId),
              inArray(workingFile.state, ['live', 'removed']),
            ),
          )
      ).map((r) => r.id),
    );
    await afterMasks();
    return ids;
  },
});

const searchOf = (...args: Parameters<typeof optionsOf>) =>
  createOverlaySearch(optionsOf(...args));

async function items(
  h: WorkingHarness,
  query: string,
  afterMasks?: () => Promise<void>,
): Promise<readonly SearchItem[]> {
  const { result } = await searchOf(h, afterMasks)(
    { query, mode: 'content', limit: 20 },
    new AbortController().signal,
  );
  if (result.kind !== 'ok') {
    assert.fail(`search did not succeed for "${query}"`);
  }
  assert.equal(result.incomplete, undefined, `incomplete for "${query}"`);
  return result.items;
}

/** Commits `mutate` on other connections while the search is paused after its mask capture. */
async function itemsAcross(
  h: WorkingHarness,
  query: string,
  mutate: () => Promise<void>,
): Promise<readonly SearchItem[]> {
  let committed = false;
  const found = await items(h, query, async () => {
    // Bounded: a search holding a row lock the writer needs fails here instead of hanging.
    await bounded(mutate(), 15_000);
    committed = true;
  });
  assert.equal(committed, true, 'the mutation committed inside the search');
  return found;
}

const identities = (found: readonly SearchItem[]) =>
  found.map(({ documentId, versionId, path }) => ({
    documentId,
    versionId,
    path,
  }));

const found = async (h: WorkingHarness, query: string): Promise<string[]> =>
  (await items(h, query)).map((i) => i.path);

test('a new working file, an edited base document and a removed base document in one overlay', async () => {
  const h = await openWorking(fx, {
    base: {
      'a.md': 'alpha apple orchard',
      'b.md': 'bravo basalt quarry',
      'c.md': 'charlie cinder harbor',
    },
  });
  // Before any change the base answers (discriminating control for the overlay assertions).
  assert.deepEqual(await found(h, 'apple'), ['a.md']);
  assert.deepEqual(await found(h, 'basalt'), ['b.md']);

  await h.mount().fs.writeFile('new.md', 'quasar nebula drift');
  await h.mount().fs.readFile('a.md');
  await h.mount().fs.writeFile('a.md', 'alpha zephyr meadow');
  await h.mount().fs.deleteFile('b.md');

  assert.deepEqual(
    await found(h, 'quasar'),
    ['new.md'],
    'new working file is found',
  );
  assert.deepEqual(
    await found(h, 'zephyr'),
    ['a.md'],
    'edit is found by its working text',
  );
  assert.deepEqual(
    await found(h, 'apple'),
    [],
    'edit is not found by its base text',
  );
  assert.deepEqual(
    await found(h, 'basalt'),
    [],
    'removed base document is not returned',
  );
  assert.deepEqual(
    await found(h, 'cinder'),
    ['c.md'],
    'untouched base document still found',
  );
  assert.deepEqual((await found(h, 'alpha OR charlie OR quasar')).sort(), [
    'a.md',
    'c.md',
    'new.md',
  ]);
});

const oneBaseDocument = () =>
  openWorking(fx, { base: { 'a.md': 'alpha apple orchard' } });

async function edit(h: WorkingHarness, text: string): Promise<void> {
  await h.mount().fs.readFile('a.md');
  await h.mount().fs.writeFile('a.md', text);
}

test('no mutation: the paused search returns exactly what an unpaused one does', async () => {
  const h = await oneBaseDocument();
  const before = identities(await items(h, 'apple'));
  assert.equal(before.length, 1);
  const baseline = headRow(before, 'baseline search item');
  const baseDoc = h.base.documents.get('a.md');
  assert.ok(baseDoc);
  assert.equal(baseline.documentId, baseDoc.documentId);
  assert.doesNotMatch(baseline.versionId, /^working:/);
  assert.deepEqual(
    identities(await itemsAcross(h, 'apple', () => Promise.resolve())),
    before,
  );
});

test('an edit committed after mask capture is not in that search: one base version, no duplicate', async () => {
  const h = await oneBaseDocument();
  const before = identities(await items(h, 'apple'));
  const during = await itemsAcross(h, 'apple', () =>
    edit(h, 'alpha apple zephyr'),
  );
  assert.deepEqual(identities(during), before);

  const next = identities(await items(h, 'apple'));
  assert.equal(next.length, 1);
  const edited = headRow(next, 'edited search item');
  const prior = headRow(before, 'pre-edit search item');
  assert.equal(edited.documentId, prior.documentId);
  assert.match(edited.versionId, /^working:/);
});

test('a discard committed after mask capture is not in that search: the working version stays', async () => {
  const h = await oneBaseDocument();
  const base = identities(await items(h, 'apple'));
  await edit(h, 'alpha zephyr meadow');
  const before = identities(await items(h, 'zephyr OR apple'));
  assert.equal(before.length, 1);
  const working = headRow(before, 'working search item');
  assert.match(working.versionId, /^working:/);

  const during = await itemsAcross(h, 'zephyr OR apple', () =>
    h.mount().discard({ path: 'a.md' }),
  );
  assert.deepEqual(identities(during), before);

  assert.deepEqual(identities(await items(h, 'zephyr OR apple')), base);
});

test('another executor and a set that is no longer open are denied', async () => {
  const h = await oneBaseDocument();
  const run = (search: ReturnType<typeof searchOf>) =>
    search(
      { query: 'apple', mode: 'content', limit: 20 },
      new AbortController().signal,
    );
  await assert.rejects(
    run(
      searchOf(h, undefined, { ...identityOf(h), executorRef: 'someone-else' }),
    ),
    AuthorityDenied,
  );
  await withMigrator(fx, (c) =>
    c.query(
      `update working_set set status = 'settled', settled_at = now() where id = $1`,
      [h.setId],
    ),
  );
  await assert.rejects(run(searchOf(h)), AuthorityDenied);
});

/** The model-facing search as one invocation, with the effect rows it left. */
function settled(h: WorkingHarness, afterMasks?: () => Promise<void>) {
  const invocation = grepInvocation();
  const search = createSettledSearch({
    ...optionsOf(h, afterMasks),
    fence: createFence(identityOf(h)),
  });
  return {
    run: () =>
      search(
        { query: 'apple', mode: 'content', limit: 20 },
        new AbortController().signal,
        invocation,
      ),
    rows: () => effectsFor(fx, h.attemptId, invocation.effectKey),
  };
}

test('a settled search records one row whose digest is the returned result', async () => {
  const h = await oneBaseDocument();
  const search = settled(h);
  const output = await search.run();
  const effectRows = await search.rows();
  assert.equal(effectRows.length, 1);
  const effect = headRow(effectRows, 'search effect row');
  assert.equal(effect.status, 'ok');
  const baseMeta = h.base.documents.get('a.md');
  assert.ok(baseMeta);
  assert.deepEqual(effect.served_observations, [
    {
      scope: 'working:candidate',
      document_id: baseMeta.documentId,
      revision: 0,
    },
  ]);
  const digest = effect.result_digest;
  assert.ok(digest);
  const stored = await fx.runtime.transaction((tx) =>
    readContentTexts(tx, h.storyId, [digest]),
  );
  const storedText = stored.get(digest);
  assert.ok(storedText);
  assert.deepEqual(JSON.parse(storedText), output);
});

test('an executor replaced after the snapshot opened is denied with no row', async () => {
  const h = await oneBaseDocument();
  const search = settled(h, () => bounded(replaceExecutor(h), 15_000));
  await assert.rejects(search.run(), AuthorityDenied);
  assert.deepEqual(await search.rows(), []);
});

test('a ranked working body erased before settlement refuses the whole result', async () => {
  const h = await oneBaseDocument();
  await edit(h, 'alpha apple erased');
  const search = settled(h, async () => {
    await bounded(
      eraseContent(fx.runtime, h.storyId, sha256('alpha apple erased')),
      15_000,
    );
  });
  await assert.rejects(search.run(), AuthorityDenied);
  assert.deepEqual(await search.rows(), []);
});

test('the ranked working prefix is chosen by stored size: later bodies are never decoded; a corrupt one fails', async () => {
  const h = await oneBaseDocument();
  for (const [path, text] of [
    ['w1.md', 'needle one'],
    ['w2.md', 'needle two'],
    ['w3.md', 'needle three'],
  ] as const) {
    await h.mount().fs.writeFile(path, text);
  }
  const corrupt = (text: string, byteLength?: number) =>
    withMigrator(fx, (c) =>
      c.query(
        `update story_play_content set payload = '\\xdeadbeef'::bytea${
          byteLength === undefined
            ? ''
            : `, byte_length = ${String(byteLength)}`
        } where story_id = $1 and digest = $2`,
        [h.storyId, sha256(text)],
      ),
    );
  // w2 claims 64 MiB, so with w1 it crosses the bound: w2 and w3 are cut before decoding.
  // Both are corrupt, so decoding either would fail the read.
  await corrupt('needle two', 64 * 1024 * 1024);
  await corrupt('needle three');
  const run = () =>
    searchOf(h)(
      { query: 'needle', mode: 'content', limit: 20 },
      new AbortController().signal,
    );
  const { result } = await run();
  assert.ok(result.kind === 'ok');
  assert.equal(result.incomplete, true);
  assert.deepEqual(
    result.items.map((i) => [i.path, i.line]),
    [['w1.md', 1]],
  );
  // A corrupt body inside the prefix fails the read; it is never a complete miss.
  await corrupt('needle one');
  await assert.rejects(run(), CorruptContentError);
});

test('metadata search finds new and renamed working documents, literally and case-sensitively', async () => {
  const h = await openWorking(fx, {
    base: { 'lore/harbor.md': 'a', 'lore/gone.md': 'b', 'lore/kept.md': 'c' },
  });
  await h.mount().fs.writeFile('lore/new_100%.md', 'd');
  await h.mount().fs.moveFile('lore/harbor.md', 'lore/port.md');
  await h.mount().fs.deleteFile('lore/gone.md');
  const search = searchOf(h);
  const paths = async (query: string): Promise<string[]> => {
    const { result } = await search(
      { query, mode: 'metadata', limit: 20 },
      new AbortController().signal,
    );
    if (result.kind !== 'ok') {
      assert.fail(`metadata search failed for "${query}"`);
    }
    return result.items.map((i) => i.path);
  };
  assert.deepEqual(await paths('lore/'), [
    'lore/kept.md',
    'lore/new_100%.md',
    'lore/port.md',
  ]);
  assert.deepEqual(await paths('_100%'), ['lore/new_100%.md']);
  assert.deepEqual(await paths('NEW_'), []);
  assert.deepEqual(await paths('gone'), []);
});

test('working metadata: a moved document keeps its pinned title; a base that is not its own exact version is refused', async () => {
  const h = await openWorking(fx, {
    base: { 'lore/harbor.md': 'a', 'lore/other.md': 'b' },
  });
  const foreign = await openWorking(fx, { base: { 'secret-title.md': 'c' } });
  await h.mount().fs.moveFile('lore/harbor.md', 'lore/port.md');
  await h.mount().fs.writeFile('lore/new.md', 'd');
  // lore/other.md is live too, validly pinned to its own base version.
  await h.mount().fs.writeFile('lore/other.md', 'b2');
  const metadata = (query: string) =>
    searchOf(h)(
      { query, mode: 'metadata', limit: 20 },
      new AbortController().signal,
    );
  const paths = async (query: string): Promise<string[]> => {
    const { result } = await metadata(query);
    assert.ok(result.kind === 'ok' && result.incomplete === undefined);
    return result.items.map((i) => i.path);
  };
  // The moved document keeps its pinned title; the new one is found by its own metadata.
  assert.deepEqual(await paths('lore/harbor'), ['lore/port.md']);
  assert.deepEqual(await paths('lore/new'), ['lore/new.md']);

  const harborMeta = h.base.documents.get('lore/harbor.md');
  assert.ok(harborMeta);
  const harbor = harborMeta.documentId;
  const versionOf = async (documentId: string): Promise<string> =>
    headRow(
      await withMigrator(fx, (c) =>
        queryRows<{ version_id: string }>(
          c,
          'select version_id from collection_document_version where document_id = $1 and to_edition is null',
          [documentId],
        ),
      ),
      'current document version',
    ).version_id;
  const own = await versionOf(harbor);
  const pointAt = (versionId: string) =>
    withSuperuser(fx, async (superuser) => {
      await superuser.query("set session_replication_role = 'replica'");
      const pointed = await superuser.query(
        `update working_file set base_version_id = $1
          where working_set_id = $2 and document_id = $3`,
        [versionId, h.setId, harbor],
      );
      assert.equal(pointed.rowCount, 1);
    });
  // A later version of the same document, outside the set's base edition.
  const later = await applyBatch(fx.runtime, h.owner, {
    collectionId: h.base.collectionId,
    operationId: crypto.randomUUID(),
    baseEdition: h.base.edition,
    changes: [
      {
        kind: 'update',
        documentId: harbor,
        expectedVersionId: own,
        title: 'Later title',
      },
    ],
  });
  assert.equal(later.kind, 'committed');
  const otherMeta = h.base.documents.get('lore/other.md');
  const foreignMeta = foreign.base.documents.get('secret-title.md');
  assert.ok(otherMeta && foreignMeta);
  const invalid = {
    // The version lore/other.md, also live, validly owns: the whole read is refused.
    'another live document of the same edition': await versionOf(
      otherMeta.documentId,
    ),
    'another collection': await versionOf(foreignMeta.documentId),
    'another edition': await versionOf(harbor),
    'a missing version': crypto.randomUUID(),
  };
  for (const [name, versionId] of Object.entries(invalid)) {
    await pointAt(versionId);
    for (const query of ['secret-title', 'Later title', 'lore/']) {
      await assert.rejects(
        metadata(query),
        (e: unknown) =>
          e instanceof LocalToolRefusal &&
          e.refusal === 'failed' &&
          e.code === 'corrupt',
        `${name}: "${query}"`,
      );
    }
  }

  // Settled, the refusal records a failed read with nothing served.
  const invocation = grepInvocation();
  await assert.rejects(
    createSettledSearch({ ...optionsOf(h), fence: createFence(identityOf(h)) })(
      { query: 'lore/', mode: 'metadata', limit: 20 },
      new AbortController().signal,
      invocation,
    ),
    LocalToolRefusal,
  );
  const rows = await effectsFor(fx, h.attemptId, invocation.effectKey);
  assert.deepEqual(
    rows.map((r) => [r.status, r.served_observations]),
    [['failed', null]],
  );

  // Restored to its own pinned version, the read succeeds again.
  await pointAt(own);
  assert.deepEqual(await paths('lore/harbor'), ['lore/port.md']);
});
