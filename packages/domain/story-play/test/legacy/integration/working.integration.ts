// WVW-07 T06c native suite: working custody (CAS, fence, receipts, views, revisions).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  StaleFileError,
} from '@mastra/core/workspace';
import { Client } from 'pg';
import type { Tx } from '@offscreen/db';
import { AuthorityDenied } from '@offscreen/stories';
import {
  InvalidWorkingPathError,
  WorkingQuotaError,
} from '../../../src/legacy/workspace/file-errors.js';
import { EffectHeldError } from '../../../src/legacy/workspace/receipts.js';
import { resolveWorkingEffect } from '../../../src/legacy/workspace/resolve.js';
import { listChanges } from '../../../src/legacy/workspace/changes.js';
import {
  CaptureRefusal,
  captureSelected,
} from '../../../src/legacy/workspace/capture.js';
import { DiscardRefusal } from '../../../src/legacy/workspace/discard.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  bounded,
  queryOne,
  queryRows,
  seedStory,
  openWorking,
  recordExecutor,
  insertAttempt,
  setAttemptStatus,
  sha256,
  waitForBlocked,
  withMigrator,
} from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

interface WorkingRevisionRow extends Record<string, unknown> {
  document_id: string;
  seq: number;
  state: string;
  content_digest: string;
}

interface ServedObservationRow extends Record<string, unknown> {
  scope: string;
  document_id: string;
  revision: number;
}

interface ToolServedRow extends Record<string, unknown> {
  served_observations: ServedObservationRow[];
}

interface CountRow extends Record<string, unknown> {
  n: number;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);

const one = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryOne<T>(admin, text, params);

const revisionsOf = (setId: string) =>
  rows<WorkingRevisionRow>(
    `select document_id, revision_seq::int as seq, state, content_digest
     from story_play_working_revision where working_set_id = $1 order by revision_seq`,
    [setId],
  );
const mtime = async (
  h: Awaited<ReturnType<typeof openWorking>>,
  path: string,
) => (await h.mount().fs.stat(path)).modifiedAt.getTime();
const tx = <T>(
  h: Awaited<ReturnType<typeof openWorking>>,
  fn: (t: Tx) => Promise<T>,
) => h.fx.runtime.transaction(fn);

test('read-your-writes through another connection; one revision per mutation, each in its own transaction', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('/notes/a.md', 'alpha');
  assert.equal(await h.mount().fs.readFile('/notes/a.md'), 'alpha');
  const st = await h.mount().fs.stat('/notes/a.md');
  assert.equal(st.modifiedAt.getTime(), 1);
  assert.equal(st.size, 5);
  assert.equal(st.path, '/notes/a.md');
  assert.equal(await h.mount().fs.exists('notes'), true);
  assert.deepEqual(await h.mount().fs.readdir('/'), [
    { name: 'notes', type: 'directory' },
  ]);
  await h.mount().fs.writeFile('/notes/a.md', 'alpha two');
  assert.equal(await h.mount().fs.readFile('/notes/a.md'), 'alpha two');
  assert.equal(await mtime(h, '/notes/a.md'), 2);
  await h.mount().fs.writeFile('/notes/b.md', 'bravo');

  const revs = await revisionsOf(h.setId);
  assert.deepEqual(
    revs.map((r) => r.seq),
    [1, 2, 3],
  );
  const x = await one(
    `select count(distinct xmin::text)::int as n from story_play_working_revision where working_set_id = $1`,
    [h.setId],
  );
  assert.equal(
    x.n,
    3,
    'each mutation appended its revision in its own transaction',
  );
  const set = await one(
    'select revision_seq::int as seq from working_set where id = $1',
    [h.setId],
  );
  assert.equal(set.seq, 3);
  const files = await rows(
    'select path, current_revision_seq::int as cur, revision::int as rev from working_file where working_set_id = $1 order by path',
    [h.setId],
  );
  assert.deepEqual(files, [
    { path: 'notes/a.md', cur: 2, rev: 2 },
    { path: 'notes/b.md', cur: 3, rev: 3 },
  ]);
  // The reads recorded what they served; the writes recorded their receipts.
  const served = await rows<ToolServedRow>(
    `select served_observations from story_play_tool_effect
     where attempt_id = $1 and served_observations is not null`,
    [h.attemptId],
  );
  assert.equal(served.length, 2);
  const firstObservation = served[0]?.served_observations[0];
  assert.ok(firstObservation);
  assert.equal(firstObservation.scope, 'working:candidate');
  assert.equal(firstObservation.revision, 1);
  assert.equal(
    (
      await one<CountRow>(
        `select count(*)::int as n from story_play_tool_effect where attempt_id = $1 and receipt_ref is not null`,
        [h.attemptId],
      )
    ).n,
    3,
  );
});

test('CAS race on two connections: exactly one write applies, the loser is stale and appends nothing', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('race.md', 'seed');
  const token = new Date(await mtime(h, 'race.md'));
  const holder = new Client({ connectionString: fx.migratorUrl });
  await holder.connect();
  try {
    await holder.query('begin');
    await holder.query('select 1 from working_set where id = $1 for update', [
      h.setId,
    ]);
    const a = h.mount().fs.writeFile('race.md', 'writer A', {
      expectedMtime: token,
    });
    const b = h.mount().fs.writeFile('race.md', 'writer B', {
      expectedMtime: token,
    });
    const settled = Promise.allSettled([a, b]);
    // Both writers are inside their transactions, waiting on the set or the attempt row.
    await waitForBlocked(fx, 2);
    await holder.query('commit');
    const [ra, rb] = await bounded(settled);
    const fulfilled = [ra, rb].filter((r) => r.status === 'fulfilled');
    const rejected = [ra, rb].filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const [rejectedOutcome] = rejected;
    assert.ok(rejectedOutcome?.status === 'rejected');
    assert.ok(rejectedOutcome.reason instanceof StaleFileError);
  } finally {
    await holder.end();
  }
  assert.equal((await revisionsOf(h.setId)).length, 2);
  const text = await h.mount().fs.readFile('race.md');
  assert.ok(text === 'writer A' || text === 'writer B');
  assert.equal(await mtime(h, 'race.md'), 2);
});

test('CAS between read and write: a token read earlier is stale after another write, and the base token is 0', async () => {
  const h = await openWorking(fx, { base: { 'lore/a.md': 'A body' } });
  const m = h.mount().fs;
  const before = await m.stat('lore/a.md');
  assert.equal(before.modifiedAt.getTime(), 0);
  await assert.rejects(
    m.writeFile('lore/a.md', 'x', { expectedMtime: new Date(5) }),
    StaleFileError,
  );
  assert.equal(
    (await revisionsOf(h.setId)).length,
    0,
    'a stale write appended nothing',
  );
  await h.mount().fs.writeFile('lore/a.md', 'A body, edited', {
    expectedMtime: before.modifiedAt,
  });
  await assert.rejects(
    h.mount().fs.writeFile('lore/a.md', 'A body, again', {
      expectedMtime: before.modifiedAt,
    }),
    StaleFileError,
    'the stale base read is refused',
  );
  assert.equal(await h.mount().fs.readFile('lore/a.md'), 'A body, edited');
  assert.equal(await mtime(h, 'lore/a.md'), 1);
  // A new document may not be created with an expected token.
  await assert.rejects(
    h.mount().fs.writeFile('fresh.md', 'x', { expectedMtime: new Date(1) }),
    StaleFileError,
  );
  const refused = await rows(
    `select status from story_play_tool_effect where attempt_id = $1 and status = 'recoverable'`,
    [h.attemptId],
  );
  assert.equal(
    refused.length,
    3,
    'each refusal recorded a receipt-less effect',
  );
});

test('the fence follows the attempt: a replaced executor, a failed attempt and its retry are each refused or admitted exactly', async () => {
  const l = await seedStory(fx);
  const h = await openWorking(fx, { story: l });
  await h.mount().fs.writeFile('f.md', 'one');

  // The executor is replaced: the old executor reads and writes nothing.
  await recordExecutor(fx, h.attemptId, 'replacement-executor');
  await assert.rejects(h.mount().fs.writeFile('g.md', 'x'), AuthorityDenied);
  await assert.rejects(h.mount().fs.readFile('f.md'), AuthorityDenied);
  await assert.rejects(h.mount().fs.deleteFile('f.md'), AuthorityDenied);
  await recordExecutor(fx, h.attemptId, h.executorRef);
  assert.equal(await h.mount().fs.readFile('f.md'), 'one');

  // The attempt fails and is replaced by a retry attempt with its own executor and set.
  await setAttemptStatus(fx, h.attemptId, 'failed_known');
  await assert.rejects(h.mount().fs.writeFile('g.md', 'x'), AuthorityDenied);
  await assert.rejects(h.mount().fs.readFile('f.md'), AuthorityDenied);
  const retryId = await withMigrator(fx, (c) =>
    insertAttempt(c, l.admissionId, 2),
  );
  assert.notEqual(retryId, h.attemptId);
  const next = await openWorking(fx, { story: l, attemptId: retryId });
  await next.mount().fs.writeFile('g.md', 'two');
  // The old executor identity cannot act on the new attempt, nor the old attempt on the new set.
  await assert.rejects(
    next.mountWith({ executorRef: h.executorRef }).fs.writeFile('h.md', 'no'),
    AuthorityDenied,
  );
  await assert.rejects(
    h.mountWith({ attemptId: retryId }).fs.writeFile('h.md', 'no'),
    AuthorityDenied,
  );
  // A member who may not play is refused too.
  await assert.rejects(
    next.mountWith({ userId: 'nobody' }).fs.writeFile('h.md', 'no'),
    AuthorityDenied,
  );
  assert.equal((await revisionsOf(h.setId)).length, 1);
  assert.equal((await revisionsOf(next.setId)).length, 1);
});

test('a lost acknowledgement is resolved from the receipt; replay appends nothing; a different intent is held', async () => {
  const h = await openWorking(fx);
  const key = 'effect-lost-ack';
  const w1 = h.mount('candidate', { effectKey: key, intent: 'write q.md one' });
  await w1.fs.writeFile('q.md', 'one');
  assert.deepEqual(w1.observed, [{ kind: 'known-applied' }]);
  const asked = {
    attemptId: h.attemptId,
    executorRef: h.executorRef,
    userId: h.owner.userId,
    effectKey: key,
  };
  const stored = await resolveWorkingEffect(fx.runtime, {
    ...asked,
    intentSha256: sha256('write q.md one'),
  });
  assert.deepEqual(stored, {
    kind: 'stored',
    result: { kind: 'write', path: 'q.md', revision: 1, digest: sha256('one') },
  });
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, {
      ...asked,
      intentSha256: sha256('something else'),
    }),
    { kind: 'held' },
  );
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, {
      ...asked,
      effectKey: 'never-sent',
      intentSha256: sha256('x'),
    }),
    { kind: 'not-found' },
  );
  await assert.rejects(
    resolveWorkingEffect(fx.runtime, {
      ...asked,
      executorRef: 'someone-else',
      intentSha256: sha256('write q.md one'),
    }),
    AuthorityDenied,
  );

  // The model retries the same call: the stored result, no second revision, no second effect.
  const before = (await revisionsOf(h.setId)).length;
  const again = h.mount('candidate', {
    effectKey: key,
    intent: 'write q.md one',
  });
  await again.fs.writeFile('q.md', 'one');
  assert.deepEqual(again.observed, [{ kind: 'known-applied' }]);
  assert.equal((await revisionsOf(h.setId)).length, before);

  // The same key with another intent is held and applies nothing.
  const held = h.mount('candidate', {
    effectKey: key,
    intent: 'write q.md two',
  });
  await assert.rejects(held.fs.writeFile('q.md', 'two'), EffectHeldError);
  assert.deepEqual(held.observed, [
    { kind: 'known-no-effect', reason: 'EffectHeldError' },
  ]);
  assert.equal((await revisionsOf(h.setId)).length, before);
  assert.equal(await h.mount().fs.readFile('q.md'), 'one');

  // Once the attempt is no longer running, an absent key is known no-effect; a stored one stays stored.
  await setAttemptStatus(fx, h.attemptId, 'failed_known');
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, {
      ...asked,
      effectKey: 'never-sent',
      intentSha256: sha256('x'),
    }),
    { kind: 'known-no-effect' },
  );
  assert.equal(
    (
      await resolveWorkingEffect(fx.runtime, {
        ...asked,
        intentSha256: sha256('write q.md one'),
      })
    ).kind,
    'stored',
  );
});

test('tombstone masking is by identity: removal, path reuse with a fresh id, and a move that keeps the id', async () => {
  const h = await openWorking(fx, {
    base: {
      'lore/a.md': 'A body',
      'lore/b.md': 'B body',
      'lore/c.md': 'C body',
    },
  });
  const a = h.base.documents.get('lore/a.md');
  const b = h.base.documents.get('lore/b.md');
  assert.ok(a);
  assert.ok(b);
  assert.equal(await h.mount().fs.readFile('lore/a.md'), 'A body');

  // Removal leaves a tombstone; the document is gone from every view.
  await h.mount().fs.deleteFile('lore/a.md');
  await assert.rejects(h.mount().fs.readFile('lore/a.md'), FileNotFoundError);
  assert.equal(await h.mount().fs.exists('lore/a.md'), false);
  assert.deepEqual(
    (await h.mount().fs.readdir('lore')).map((e) => e.name),
    ['b.md', 'c.md'],
  );
  let changes = await tx<Awaited<ReturnType<typeof listChanges>>>(h, (t) =>
    listChanges(t, h.setId),
  );
  assert.deepEqual(
    changes.map((c) => [c.kind, c.documentId, c.path, c.basePath]),
    [['removed', a.documentId, null, 'lore/a.md']],
  );
  const removed = (await revisionsOf(h.setId))[0];
  assert.ok(removed);
  assert.equal(removed.state, 'removed');
  assert.equal(removed.content_digest, null);

  // Path reuse after removal: a different document at the same path, the tombstone still masks the base.
  await h.mount().fs.writeFile('lore/a.md', 'A, replaced');
  assert.equal(await h.mount().fs.readFile('lore/a.md'), 'A, replaced');
  assert.deepEqual(
    (await h.mount().fs.readdir('lore')).map((e) => e.name),
    ['a.md', 'b.md', 'c.md'],
  );
  const fresh = await one(
    `select document_id from working_file where working_set_id = $1 and state = 'live'`,
    [h.setId],
  );
  assert.notEqual(
    fresh.document_id,
    a.documentId,
    'a fresh id at a reused path',
  );
  changes = await tx(h, (t) => listChanges(t, h.setId));
  assert.deepEqual(changes.map((c) => c.kind).sort(), ['added', 'removed']);

  // A move keeps the document id; the old path is masked by identity.
  await h.mount().fs.moveFile('lore/b.md', 'lore/b2.md');
  assert.equal(await h.mount().fs.readFile('lore/b2.md'), 'B body');
  await assert.rejects(h.mount().fs.readFile('lore/b.md'), FileNotFoundError);
  changes = await tx(h, (t) => listChanges(t, h.setId));
  const moved = changes.find((c) => c.kind === 'moved');
  assert.ok(moved);
  assert.equal(moved.documentId, b.documentId);
  assert.equal(moved.path, 'lore/b2.md');
  assert.equal(moved.basePath, 'lore/b.md');
  // The base document is not shown twice.
  assert.deepEqual(
    (await h.mount().fs.readdir('lore')).map((e) => e.name),
    ['a.md', 'b2.md', 'c.md'],
  );

  // Another document may take the vacated path with a fresh id; discarding the move is then refused.
  await h.mount().fs.writeFile('lore/b.md', 'new b');
  const before = (await revisionsOf(h.setId)).length;
  const refused = h.mount();
  await assert.rejects(
    refused.discard({ path: 'lore/b2.md' }),
    (e: unknown) => e instanceof DiscardRefusal && e.code === 'path_occupied',
  );
  assert.equal(
    (await revisionsOf(h.setId)).length,
    before,
    'path_occupied changed nothing',
  );
  const newB = (
    await one(
      `select document_id from working_file where working_set_id = $1 and path = 'lore/b.md' and state = 'live'`,
      [h.setId],
    )
  ).document_id;
  assert.notEqual(newB, b.documentId);

  // Free the path (a new document is discarded); now the move can be discarded and the base shows again.
  await h.mount().fs.deleteFile('lore/b.md');
  await h.mount().discard({ path: 'lore/b2.md' });
  assert.equal(await h.mount().fs.readFile('lore/b.md'), 'B body');
  await assert.rejects(h.mount().fs.readFile('lore/b2.md'), FileNotFoundError);
  // Its token is the discard revision, never a previously issued one.
  const issued = (await revisionsOf(h.setId)).map((r) => r.seq);
  assert.equal(await mtime(h, 'lore/b.md'), Math.max(...issued));

  // The removal can be discarded through the base path.
  await h
    .mount()
    .discard({ removed: 'lore/a.md' })
    .catch((e: unknown) => {
      assert.ok(e instanceof DiscardRefusal);
      assert.equal(
        e.code,
        'path_occupied',
        'the replacement still occupies lore/a.md',
      );
    });
  await h.mount().fs.deleteFile('lore/a.md');
  await h.mount().discard({ removed: 'lore/a.md' });
  assert.equal(await h.mount().fs.readFile('lore/a.md'), 'A body');
});

test('a moved working document keeps its id and gains one revision', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('m/one.md', 'moving body');
  const file = await one(
    'select document_id from working_file where working_set_id = $1',
    [h.setId],
  );
  await h.mount().fs.moveFile('m/one.md', 'm/deep/two.md');
  const after = await rows(
    'select document_id, path, current_revision_seq::int as cur from working_file where working_set_id = $1',
    [h.setId],
  );
  assert.deepEqual(after, [
    { document_id: file.document_id, path: 'm/deep/two.md', cur: 2 },
  ]);
  assert.equal(await h.mount().fs.readFile('m/deep/two.md'), 'moving body');
  await assert.rejects(h.mount().fs.readFile('m/one.md'), FileNotFoundError);
  // Moving onto an existing document is refused and changes nothing.
  await h.mount().fs.writeFile('m/three.md', 'x');
  await assert.rejects(
    h.mount().fs.moveFile('m/three.md', 'm/deep/two.md'),
    FileExistsError,
  );
  assert.equal((await revisionsOf(h.setId)).length, 3);
});

test('path reuse after discard gives a fresh id and a token that was never issued before', async () => {
  const h = await openWorking(fx);
  const tokens: number[] = [];
  const ids: string[] = [];
  const idAt = async () =>
    (
      await one<{ document_id: string }>(
        `select document_id from working_file where working_set_id = $1 and path = 'n.md' and state = 'live'`,
        [h.setId],
      )
    ).document_id;
  await h.mount().fs.writeFile('n.md', 'first');
  tokens.push(await mtime(h, 'n.md'));
  ids.push(await idAt());
  const firstToken = tokens[0];
  assert.ok(firstToken !== undefined);
  const oldToken = new Date(firstToken);
  await h.mount().fs.deleteFile('n.md'); // a new document: discarded, not tombstoned
  await assert.rejects(h.mount().fs.readFile('n.md'), FileNotFoundError);
  const lastRevision = (await revisionsOf(h.setId)).at(-1);
  assert.ok(lastRevision);
  assert.equal(
    lastRevision.state,
    'discarded',
    'deleting a new document discards it',
  );
  await h.mount().fs.writeFile('n.md', 'second');
  tokens.push(await mtime(h, 'n.md'));
  ids.push(await idAt());
  await h.mount().discard({ path: 'n.md' });
  await h.mount().fs.writeFile('n.md', 'third');
  tokens.push(await mtime(h, 'n.md'));
  ids.push(await idAt());

  assert.equal(new Set(ids).size, 3, 'each incarnation has its own id');
  assert.equal(new Set(tokens).size, 3, 'no token is ever reissued');
  assert.deepEqual(
    tokens,
    [...tokens].sort((x, y) => x - y),
  );
  await assert.rejects(
    h.mount().fs.writeFile('n.md', 'late', { expectedMtime: oldToken }),
    StaleFileError,
  );
  assert.equal(await h.mount().fs.readFile('n.md'), 'third');
  const { n } = await one(
    `select count(*)::int as n from working_file where working_set_id = $1`,
    [h.setId],
  );
  assert.equal(n, 3, 'rows are never deleted');
  // A discarded base document shows its base again, tokened with the discard revision.
  const g = await openWorking(fx, { base: { 'x/base.md': 'base text' } });
  await g.mount().fs.writeFile('x/base.md', 'edited');
  await g.mount().discard({ path: 'x/base.md' });
  assert.equal(await g.mount().fs.readFile('x/base.md'), 'base text');
  assert.equal(await mtime(g, 'x/base.md'), 2);
  await assert.rejects(
    g
      .mount()
      .fs.writeFile('x/base.md', 'stale', { expectedMtime: new Date(1) }),
    StaleFileError,
  );
  await g
    .mount()
    .fs.writeFile('x/base.md', 'ok', { expectedMtime: new Date(2) });
  assert.equal(await mtime(g, 'x/base.md'), 3);
});

test('revisions and content survive settlement; a settled or closed set accepts nothing', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('s.md', 'kept');
  await h.mount().fs.writeFile('s.md', 'kept, and edited');
  const before = await revisionsOf(h.setId);
  assert.equal(before.length, 2);
  await setAttemptStatus(fx, h.attemptId, 'sealed');
  await withMigrator(fx, (c) =>
    c.query(
      `update working_set set status = 'settled', settled_at = now() where id = $1`,
      [h.setId],
    ),
  );
  assert.deepEqual(await revisionsOf(h.setId), before);
  const content = await one(
    `select count(*)::int as n from story_play_content c
     join story_play_working_revision r on r.story_id = c.story_id and r.content_digest = c.digest
     where r.working_set_id = $1 and c.payload is not null`,
    [h.setId],
  );
  assert.equal(content.n, 2);
  await assert.rejects(h.mount().fs.writeFile('t.md', 'late'), AuthorityDenied);
  assert.deepEqual(await revisionsOf(h.setId), before);

  // A running attempt over a closed set is refused too.
  const g = await openWorking(fx);
  await g.mount().fs.writeFile('s.md', 'x');
  await withMigrator(fx, (c) =>
    c.query(`update working_set set status = 'closed' where id = $1`, [
      g.setId,
    ]),
  );
  await assert.rejects(g.mount().fs.writeFile('t.md', 'late'), AuthorityDenied);
  assert.equal((await revisionsOf(g.setId)).length, 1);
});

test('one body per story digest, class follows the area, and the candidate class wins', async () => {
  const h = await openWorking(fx);
  const text = 'the same body\n'.repeat(20);
  await h.mount('scratch').fs.writeFile('s/one.md', text);
  const digest = sha256(text);
  const classOf = async () =>
    await one(
      'select class, count(*) over () as n from story_play_content where story_id = $1 and digest = $2',
      [h.storyId, digest],
    );
  assert.equal((await classOf()).class, 'optional');
  await h.mount().fs.writeFile('c/one.md', text);
  assert.equal(
    (await classOf()).class,
    'authoritative',
    'upgraded by the candidate area',
  );
  await h.mount().fs.writeFile('c/two.md', text);
  await h.mount('scratch').fs.writeFile('s/two.md', text);
  const final = await classOf();
  assert.equal(final.class, 'authoritative', 'never downgraded by scratch');
  assert.equal(Number(final.n), 1, 'a body is stored once per story digest');
  assert.equal(
    (
      await one(
        `select count(*)::int as n from story_play_working_revision where working_set_id = $1 and content_digest = $2`,
        [h.setId, digest],
      )
    ).n,
    4,
    'every revision refers to the one body',
  );
  // Another story stores its own row for the same text.
  const other = await openWorking(fx);
  await other.mount().fs.writeFile('c/one.md', text);
  assert.equal(
    (
      await one(
        'select count(*)::int as n from story_play_content where digest = $1',
        [digest],
      )
    ).n,
    2,
  );
  // The scratch area has no base and never sees the candidate documents.
  await assert.rejects(
    h.mount('scratch').fs.readFile('c/one.md'),
    FileNotFoundError,
  );
});

test('an edit stores a delta against its captured text, and reads back exactly', async () => {
  const h = await openWorking(fx);
  const text = 'a paragraph of prose that goes on and on.\n'.repeat(200);
  await h.mount().fs.writeFile('d.md', text);
  const edited = `${text}one more line\n`;
  await h.mount().fs.writeFile('d.md', edited);
  assert.equal(await h.mount().fs.readFile('d.md'), edited);
  const row = await one(
    `select encoding, base_digest, depth, chain_bytes from story_play_content where story_id = $1 and digest = $2`,
    [h.storyId, sha256(edited)],
  );
  assert.equal(row.encoding, 'zstd-delta');
  assert.equal(row.base_digest, sha256(text));
  assert.equal(row.depth, 1);
});

test('a candidate move of a base document stores its body under the story digest', async () => {
  const h = await openWorking(fx, { base: { 'p/old.md': 'moved base body' } });
  await h.mount().fs.moveFile('p/old.md', 'p/new.md');
  const row = await one(
    `select class, encoding from story_play_content where story_id = $1 and digest = $2`,
    [h.storyId, sha256('moved base body')],
  );
  assert.equal(row.class, 'authoritative');
  assert.equal(await h.mount().fs.readFile('p/new.md'), 'moved base body');
});

test('scratch content is never capturable', async () => {
  const h = await openWorking(fx);
  await h.mount('scratch').fs.writeFile('s/a.md', 'scratch text');
  await h.mount().fs.writeFile('story.md', 'story text');
  await assert.rejects(
    tx(h, (t) => captureSelected(t, h.setId, [{ path: '/scratch/s/a.md' }])),
    (e: unknown) => e instanceof CaptureRefusal && e.code === 'scratch-path',
  );
  const captured = await tx<Awaited<ReturnType<typeof captureSelected>>>(
    h,
    (t) => captureSelected(t, h.setId, [{ path: '/story/story.md' }]),
  );
  const [firstCapture] = captured;
  assert.ok(firstCapture);
  assert.equal(firstCapture.kind, 'added');
  assert.equal(firstCapture.bodySha256, sha256('story text'));
});

test('every provider error maps to its class; no host or absolute path appears', async () => {
  const h = await openWorking(fx, { base: { 'lore/a.md': 'A body' } });
  const m = () => h.mount().fs;
  await m().writeFile('dir/file.md', 'x');
  await assert.rejects(m().readFile('missing.md'), FileNotFoundError);
  await assert.rejects(m().readFile('dir'), IsDirectoryError);
  await assert.rejects(m().writeFile('dir', 'x'), IsDirectoryError);
  await assert.rejects(
    m().writeFile('dir/file.md/inner.md', 'x'),
    NotDirectoryError,
  );
  await assert.rejects(
    m().writeFile('dir/file.md', 'x', { overwrite: false }),
    FileExistsError,
  );
  await assert.rejects(m().deleteFile('nothing.md'), FileNotFoundError);
  await assert.rejects(m().readdir('nowhere'), DirectoryNotFoundError);
  await assert.rejects(m().readdir('dir/file.md'), NotDirectoryError);
  // stat's missing-file error is the ESM class Mastra's read-before-write check recognizes.
  const { FileNotFoundError: MastraFileNotFoundError } =
    await import('@mastra/core/workspace');
  await assert.rejects(m().stat('nothing.md'), MastraFileNotFoundError);
  for (const bad of ['../escape.md', 'a/../b.md', 'a\\b.md', 'a//b.md', '']) {
    await assert.rejects(m().writeFile(bad, 'x'), InvalidWorkingPathError, bad);
  }
  await assert.rejects(m().appendFile('dir/file.md', 'x'), PermissionError);
  await assert.rejects(
    m().copyFile('dir/file.md', 'dir/copy.md'),
    PermissionError,
  );
  await assert.rejects(m().mkdir('anew'), PermissionError);
  await assert.rejects(m().rmdir('dir'), PermissionError);
  await assert.rejects(
    m().writeFile('big.md', 'x'.repeat(8 * 1024 * 1024 + 1)),
    (e: unknown) =>
      e instanceof WorkingQuotaError && e.violation === 'file-bytes',
  );
  await assert.rejects(
    m().moveFile('dir/file.md', 'lore/a.md'),
    FileExistsError,
  );
  await assert.rejects(m().moveFile('nothing.md', 'x.md'), FileNotFoundError);

  // No host or absolute path surfaces anywhere a model could read it.
  assert.equal('resolveAbsolutePath' in m(), false);
  const info = await m().getInfo?.();
  assert.ok(info);
  const seen: string[] = [JSON.stringify(info)];
  for (const op of [
    () => m().readFile('missing.md'),
    () => m().readFile('dir'),
    () => m().writeFile('../x', 'x'),
    () => m().deleteFile('nothing.md'),
    () => m().readdir('nowhere'),
  ]) {
    await op().catch((e: unknown) =>
      seen.push(e instanceof Error ? e.message : String(e)),
    );
  }
  seen.push(JSON.stringify(await m().stat('dir/file.md')));
  seen.push(JSON.stringify(await m().readdir('/', { recursive: true })));
  for (const text of seen) {
    assert.ok(!text.includes(process.cwd()), text);
    assert.ok(!/\/(home|tmp|mnt|usr|var|etc)\b|[A-Za-z]:\\/.test(text), text);
  }
  // Refusals before any write appended no revision beyond the one successful write.
  assert.equal((await revisionsOf(h.setId)).length, 1);
});
