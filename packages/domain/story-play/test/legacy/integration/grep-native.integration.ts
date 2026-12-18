// WVW-07 group acceptance: grep bounds on a native database (slow page, abort, no lock while
// matching). Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. Ordering comes
// from pg_locks / pg_stat_activity, not sleeps.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { AuthorityDenied } from '@offscreen/stories';
import { CodecBusyError } from '@offscreen/text-versioning';
import { lockContentScopeShared } from '../../../src/legacy/content/locks.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import {
  prepareContent,
  putContent,
} from '../../../src/legacy/content/write.js';
import { readContentTexts } from '../../../src/legacy/content/read.js';
import { storyRetainedDraft } from '../../../src/legacy/db/tables/index.js';
import {
  MAX_GREP_OUTPUT_BYTES,
  MAX_GREP_RESULTS,
  grepSnapshot,
  workingGrepMount,
  type GrepMount,
} from '../../../src/legacy/writing/retrieval/grep.js';
import { effectiveDocuments } from '../../../src/legacy/workspace/views.js';
import {
  draftGrepMount,
  editionGrepMount,
} from '../../../src/legacy/writing/retrieval/grep-mounts.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import {
  bounded,
  effectRows,
  effectsFor,
  grepHost,
  grepInvocation,
  headRow,
  holdTableLock,
  identityOf,
  openWorking,
  queryOne,
  queryRows,
  replaceExecutor,
  runGrep,
  runtimeBackends,
  sha256,
  waitForBlocked,
  waitForMatching,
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

interface CountRow extends Record<string, unknown> {
  n: number;
}

const lockWaiters = (): Promise<number> =>
  withSuperuser(fx, (c) =>
    queryOne<CountRow>(
      c,
      `select count(*)::int as n from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock'`,
    ).then((row) => row.n),
  );

const settle = <T>(p: Promise<T>) =>
  p.then(
    (value) => ({ value, error: undefined as unknown }),
    (error: unknown) => ({ value: undefined, error }),
  );

async function slowPage(how: 'deadline' | 'abort'): Promise<{
  elapsed: number;
  waitersAfter: number;
  settled: Awaited<
    ReturnType<typeof settle<Awaited<ReturnType<typeof runGrep>>>>
  >;
  effects: Awaited<ReturnType<typeof effectRows>>;
  again: Awaited<ReturnType<typeof runGrep>>;
}> {
  const h = await openWorking(fx, { base: { 'a.md': 'alpha' } });
  const hold = await holdTableLock(fx, 'working_set');
  const controller = new AbortController();
  let settled, elapsed, waitersAfter;
  try {
    const started = performance.now();
    const grep = settle(
      runGrep(h, {
        pattern: 'alpha',
        signal: controller.signal,
        ...(how === 'deadline' && { deadlineMs: 1500 }),
      }),
    );
    await waitForBlocked(fx, 1); // the page statement waits on the lock
    if (how === 'abort') {
      controller.abort();
    }
    settled = await bounded(grep);
    elapsed = performance.now() - started;
    waitersAfter = await lockWaiters();
  } finally {
    await hold.release();
  }
  const effects = await effectRows(fx, h.attemptId);
  const again = await runGrep(h, { pattern: 'alpha' });
  return { elapsed, waitersAfter, settled, effects, again };
}

test('slow page cancel mechanics: the remaining-deadline statement_timeout ends the waiting statement (1.5 s, not the 5 s default)', async () => {
  const r = await slowPage('deadline');
  assert.ok(
    r.elapsed >= 1000 && r.elapsed < 4000,
    `elapsed ${String(r.elapsed)}`,
  );
  assert.equal(r.waitersAfter, 0, 'the page query is no longer waiting');
  // Negative control: the same grep with the table free finds the document.
  assert.equal(r.again.incomplete, null);
  assert.deepEqual(
    r.again.matches.map((m) => m.path),
    ['a.md'],
  );
});

test('slow page contract: the cancelled page returns incomplete "deadline" and an ok effect row', async () => {
  const r = await slowPage('deadline');
  assert.equal(
    r.settled.error,
    undefined,
    `rejected with ${String(r.settled.error)}`,
  );
  assert.equal(r.settled.value?.incomplete, 'deadline');
  assert.equal(r.effects.at(-1)?.status, 'ok');
});

test('abort cancel mechanics: abort ends the in-flight page query long before the deadline, and no cancel reaches a later statement', async () => {
  const r = await slowPage('abort');
  assert.ok(r.elapsed < 3500, `elapsed ${String(r.elapsed)}`);
  assert.equal(r.waitersAfter, 0);
  assert.equal(
    r.again.incomplete,
    null,
    'a later operation on the pool is not hit by a stray cancel',
  );
  assert.equal(r.again.matches.length, 1);
});

test('abort contract: the aborted page returns incomplete "aborted"', async () => {
  const r = await slowPage('abort');
  assert.equal(
    r.settled.error,
    undefined,
    `rejected with ${String(r.settled.error)}`,
  );
  assert.equal(r.settled.value?.incomplete, 'aborted');
});

test('no row lock is held while the worker matches: a write fence acquires the attempt meanwhile', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('cat.md', `${'a'.repeat(300)}c`);
  const grep = runGrep(h, { pattern: 'a*a*a*a*a*b', deadlineMs: 3000 });
  const probe = await waitForMatching(fx);
  assert.equal(
    probe.has_xmin,
    true,
    'one snapshot is held across statements (REPEATABLE READ)',
  );
  interface SessionLockRow extends Record<string, unknown> {
    locktype: string;
    mode: string;
    granted: boolean;
  }
  await withSuperuser(fx, async (c) => {
    const locks = await queryRows<SessionLockRow>(
      c,
      `select locktype, mode, granted from pg_locks where pid = $1`,
      [probe.pid],
    );
    assert.ok(locks.length > 0);
    for (const row of locks) {
      assert.ok(
        ['relation', 'virtualxid'].includes(row.locktype) &&
          (row.locktype === 'virtualxid' || row.mode === 'AccessShareLock'),
        `no row, tuple or xid lock while matching: ${row.locktype}/${row.mode}`,
      );
    }
  });
  // The write fence (member FOR SHARE, attempt FOR NO KEY UPDATE) and a member write are not blocked.
  const grant = await bounded(
    fx.runtime.transaction(async (tx) => {
      await tx.execute(sql`select set_config('lock_timeout', '1000', true)`);
      return createFence(identityOf(h))(tx);
    }),
  );
  assert.equal(grant.attemptId, h.attemptId);
  await withMigrator(fx, async (c) => {
    await c.query(`set lock_timeout = '1000ms'`);
    await c.query(
      `update story_member set can_read = can_read where story_id = $1 and user_id = $2`,
      [h.storyId, h.owner.userId],
    );
  });
  const out = await bounded(grep);
  assert.equal(
    out.incomplete,
    'deadline',
    'the catastrophic pattern was bounded by the worker deadline',
  );
  assert.equal(
    (await runtimeBackends(fx, `state = 'idle in transaction'`)).length,
    0,
  );
});

test('an effect transaction waiting for the fence sees the backend release: a held write fence conflicts with a second one', async () => {
  // Discriminating control for the fence probe above: a held write fence does block another fence.
  const h = await openWorking(fx);
  const holder = new Client({ connectionString: fx.migratorUrl });
  await holder.connect();
  try {
    await holder.query('begin');
    await holder.query(
      'select 1 from story_play_attempt where id = $1 for no key update',
      [h.attemptId],
    );
    await assert.rejects(
      fx.runtime.transaction(async (tx) => {
        await tx.execute(sql`select set_config('lock_timeout', '300', true)`);
        return createFence(identityOf(h))(tx);
      }),
      (e: { code?: string; cause?: { code?: string } }) =>
        (e.code ?? e.cause?.code) === '55P03',
    );
  } finally {
    await holder.query('rollback');
    await holder.end();
  }
});

// WVW-R02 T02: one aggregate snapshot, one settlement.

const story = (h: WorkingHarness): GrepMount =>
  workingGrepMount({
    prefix: '/story',
    storyId: h.storyId,
    attemptId: h.attemptId,
    setId: h.setId,
    area: 'candidate',
  });

const reference = (
  h: WorkingHarness,
  authorize: () => Promise<void> = () => Promise.resolve(),
): GrepMount =>
  editionGrepMount({
    prefix: '/reference/lore',
    edition: { collectionId: h.base.collectionId, edition: h.base.edition },
    authorize,
  });

const request = (pattern: string, maxResults = 100) => ({
  pattern,
  path: '',
  caseSensitive: true,
  contextLines: 0,
  maxResults,
});

/** Runs the aggregate as one invocation and returns its output with its effect rows. */
async function grepped(
  h: WorkingHarness,
  mounts: readonly GrepMount[],
  pattern: string,
  maxResults?: number,
) {
  const invocation = grepInvocation();
  const output = await grepSnapshot(
    grepHost(h, invocation),
    mounts,
    request(pattern, maxResults),
  );
  const rows = await effectsFor(fx, h.attemptId, invocation.effectKey);
  assert.equal(rows.length, 1, 'one effect row for this invocation');
  return { output, row: headRow(rows, 'one effect row for this invocation') };
}

const storedResults = (h: WorkingHarness): Promise<number> =>
  withMigrator(fx, (c) =>
    queryOne<CountRow>(
      c,
      `select count(*)::int as n from story_play_content
           where story_id = $1 and media_type = 'application/json'`,
      [h.storyId],
    ).then((row) => row.n),
  );

async function retainDraft(h: WorkingHarness, text: string): Promise<string> {
  const id = randomUUID();
  const content = await prepareContent({ text });
  await fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, h.storyId);
    await putContent(tx, h.storyId, content, 'text/markdown', 'authoritative');
    await tx.insert(storyRetainedDraft).values({
      id,
      storyId: h.storyId,
      path: '/old.md',
      contentDigest: content.digest,
      createdAtSequence: 0,
    });
  });
  return id;
}

test('an edit committed while the aggregate scans stays out of it: one version across mounts', async () => {
  const h = await openWorking(fx, { base: { 'b.md': 'needle base' } });
  await h.mount().fs.writeFile('a.md', 'needle before');
  // Runs after the reference mount has read in the snapshot and before /story is scanned.
  const writer: GrepMount = {
    prefix: '/between',
    scan: async () => {
      await bounded(h.mount().fs.writeFile('a.md', 'needle after'), 15_000);
      await bounded(h.mount().fs.writeFile('c.md', 'needle new'), 15_000);
    },
  };
  const found = async (mounts: readonly GrepMount[]) =>
    (await grepped(h, mounts, 'needle')).output.matches.map((m) => [
      m.path,
      m.text,
    ]);
  assert.deepEqual(await found([reference(h), writer, story(h)]), [
    ['/reference/lore/b.md', 'needle base'],
    ['/story/a.md', 'needle before'],
    ['/story/b.md', 'needle base'],
  ]);
  assert.deepEqual(await found([story(h)]), [
    ['/story/a.md', 'needle after'],
    ['/story/b.md', 'needle base'],
    ['/story/c.md', 'needle new'],
  ]);
});

test('an aggregate over the serialized budget is cut, reported and stored as returned', async () => {
  const h = await openWorking(fx);
  const line = `needle ${'x'.repeat(150)}`;
  await h.mount().fs.writeFile('big.md', Array(900).fill(line).join('\n'));
  const { output, row } = await grepped(
    h,
    [story(h)],
    'needle',
    MAX_GREP_RESULTS,
  );
  assert.equal(output.incomplete, 'result-limit');
  assert.ok(output.matches.length > 0 && output.matches.length < 900);
  const serialized = JSON.stringify(output);
  assert.ok(Buffer.byteLength(serialized) <= MAX_GREP_OUTPUT_BYTES);
  const digest = row.result_digest;
  assert.ok(digest);
  const stored = await fx.runtime.transaction((tx) =>
    readContentTexts(tx, h.storyId, [digest]),
  );
  assert.deepEqual(JSON.parse(stored.get(digest) ?? 'null'), output);
});

test('a successful aggregate records one row whose digest is the returned result, with each exact source', async () => {
  const h = await openWorking(fx, { base: { 'b.md': 'needle base' } });
  await h.mount().fs.writeFile('a.md', 'needle working');
  const draftId = await retainDraft(h, 'needle draft');
  const { output, row } = await grepped(
    h,
    [
      story(h),
      reference(h),
      draftGrepMount({ prefix: '/drafts', storyId: h.storyId }),
    ],
    'needle',
  );
  assert.deepEqual(
    output.matches.map((m) => m.path),
    ['/drafts/old.md', '/reference/lore/b.md', '/story/a.md', '/story/b.md'],
  );
  assert.equal(row.status, 'ok');
  const resultDigest = row.result_digest;
  assert.ok(resultDigest);
  const stored = await fx.runtime.transaction((tx) =>
    readContentTexts(tx, h.storyId, [resultDigest]),
  );
  const storedText = stored.get(resultDigest);
  assert.ok(storedText);
  assert.deepEqual(JSON.parse(storedText), output);

  const baseMeta = h.base.documents.get('b.md');
  assert.ok(baseMeta);
  const baseId = baseMeta.documentId;
  const { collectionId, edition } = h.base;
  const served = row.served_observations;
  assert.ok(served);
  assert.equal(served.length, 4);
  assert.deepEqual(served[0], {
    scope: 'draft',
    document_id: draftId,
    revision: 0,
  });
  assert.deepEqual(served[1], {
    scope: `adoption:${collectionId}@${String(edition)}`,
    document_id: baseId,
    revision: edition,
  });
  const workingObservation = served[2];
  assert.ok(workingObservation);
  assert.equal(workingObservation.scope, 'working:candidate');
  assert.ok(workingObservation.revision > 0);
  assert.deepEqual(served[3], {
    scope: 'working:candidate',
    document_id: baseId,
    revision: 0,
  });
});

test('maxResults 1 keeps the earliest path whichever source holds it, and only its observation', async () => {
  const h = await openWorking(fx, { base: { 'b.md': 'needle base' } });
  await h.mount().fs.writeFile('a.md', 'needle working');
  const first = await grepped(h, [story(h)], 'needle', 1);
  assert.deepEqual(
    first.output.matches.map((m) => m.path),
    ['/story/a.md'],
  );
  assert.equal(first.output.incomplete, 'result-limit');
  const firstServed = first.row.served_observations;
  assert.ok(firstServed);
  assert.equal(firstServed.length, 1);
  const firstObservation = headRow(firstServed, 'first served observation');
  const baseDoc = h.base.documents.get('b.md');
  assert.ok(baseDoc);
  assert.notEqual(firstObservation.document_id, baseDoc.documentId);

  await h.mount().fs.writeFile('c.md', 'needle later');
  const second = await grepped(h, [story(h)], 'needle base|needle later', 1);
  assert.deepEqual(
    second.output.matches.map((m) => m.path),
    ['/story/b.md'],
  );
  const secondServed = second.row.served_observations;
  assert.ok(secondServed);
  assert.equal(secondServed.length, 1);
});

test('a discarded base document is served at its effective revision', async () => {
  const h = await openWorking(fx, { base: { 'a.md': 'needle base' } });
  await h.mount().fs.readFile('a.md');
  await h.mount().fs.writeFile('a.md', 'changed');
  await h.mount().discard({ path: 'a.md' });
  const effective = headRow(
    await fx.runtime.transaction((tx) =>
      effectiveDocuments(tx, h.setId, 'candidate', { path: 'a.md' }),
    ),
    'effective document for a.md',
  );
  assert.ok(effective.revision > 0);
  const { row } = await grepped(h, [story(h)], 'needle');
  const served = row.served_observations;
  assert.ok(served);
  const observation = headRow(served, 'served observation');
  assert.equal(observation.revision, effective.revision);
});

test('a later mount that denies or is busy discards the earlier mount: nothing served or stored', async () => {
  const h = await openWorking(fx, { base: { 'a.md': 'needle' } });
  for (const [error, status] of [
    [new AuthorityDenied(), 'denied'],
    [new CodecBusyError(), 'recoverable'],
  ] as const) {
    const invocation = grepInvocation();
    await assert.rejects(
      grepSnapshot(
        grepHost(h, invocation),
        [story(h), reference(h, () => Promise.reject(error))],
        request('needle'),
      ),
      (thrown) => thrown === error,
    );
    assert.deepEqual(await effectsFor(fx, h.attemptId, invocation.effectKey), [
      { status, served_observations: null, result_digest: null },
    ]);
  }
  assert.equal(await storedResults(h), 0);
});

test('no authority row lock while a reference matcher is paused: the executor is replaced and the grep is denied', async () => {
  const h = await openWorking(fx, { base: { 'a.md': 'needle' } });
  const mount = reference(h);
  let replaced = false;
  const paused: GrepMount = {
    prefix: mount.prefix,
    scan: (scan) =>
      mount.scan({
        ...scan,
        matcher: {
          ...scan.matcher,
          matchBody: async (text, bounds) => {
            await bounded(replaceExecutor(h), 15_000);
            replaced = true;
            return scan.matcher.matchBody(text, bounds);
          },
        },
      }),
  };
  const invocation = grepInvocation();
  await assert.rejects(
    grepSnapshot(grepHost(h, invocation), [paused], request('needle')),
    AuthorityDenied,
  );
  assert.equal(replaced, true, 'the replacement committed during matching');
  assert.deepEqual(await effectsFor(fx, h.attemptId, invocation.effectKey), []);
});

test('a source erased before settlement is neither returned nor stored again', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('a.md', 'needle to be erased');
  const eraser: GrepMount = {
    prefix: '/z',
    scan: async () => {
      await bounded(
        eraseContent(fx.runtime, h.storyId, sha256('needle to be erased')),
        15_000,
      );
    },
  };
  const invocation = grepInvocation();
  await assert.rejects(
    grepSnapshot(
      grepHost(h, invocation),
      [story(h), eraser],
      request('needle'),
    ),
    AuthorityDenied,
  );
  assert.deepEqual(await effectsFor(fx, h.attemptId, invocation.effectKey), []);
  assert.equal(await storedResults(h), 0);
});
