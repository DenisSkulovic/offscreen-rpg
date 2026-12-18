// WVW-07 group acceptance: read and lock concurrency (two connections), AUTHZ-Q1 / R1-10 / R3
// per-provider negatives, R1-1 removal capture, R1-2 discard token, 8 MiB overlay ranking.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. Concurrent steps are ordered
// by pg_locks / pg_stat_activity observation, never by sleeps.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { StaleFileError } from '@mastra/core/workspace';
import { Client } from 'pg';
import { applyBatch, rankWorkingBodies } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { createFence } from '../../src/writing/attempts/fence.js';
import {
  CaptureRefusal,
  captureSelected,
  type CapturedChange,
} from '../../src/workspace/capture.js';
import { listChanges } from '../../src/workspace/changes.js';
import { resolveWorkingEffect } from '../../src/workspace/resolve.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import {
  bounded,
  directMount,
  effectRows,
  headRow,
  holdTableLock,
  identityOf,
  openWorking,
  queryRows,
  runGrep,
  sha256,
  waitForBlocked,
  waitForMatching,
  withMigrator,
  withSuperuser,
  type WorkingHarness,
} from '../fixtures/rows.js';

let fx: StoryPlayFixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx.cleanup();
});

const settle = <T>(p: Promise<T>) =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
const migrate = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) =>
  withMigrator(fx, async (c) => {
    await c.query(`set lock_timeout = '1500ms'`); // a blocked statement fails loudly instead of hanging
    return queryRows<T>(c, text, params);
  });

/** A catastrophic-for-backtracking body keeps the worker matching until the grep deadline. */
const SLOW = { pattern: 'a*a*a*a*a*b', body: `${'a'.repeat(300)}c` };

/** Starts a grep that is matching (idle in transaction, snapshot held), runs `during`, returns the grep outcome. */
async function duringMatching(
  h: WorkingHarness,
  during: () => Promise<void>,
  options: { deadlineMs?: number } = {},
) {
  await h.mount().fs.writeFile('w/cat.md', SLOW.body);
  const before = (await effectRows(fx, h.attemptId)).length;
  const grep = settle(
    runGrep(h, {
      pattern: SLOW.pattern,
      deadlineMs: options.deadlineMs ?? 2500,
    }),
  );
  await waitForMatching(fx);
  await during();
  const outcome = await bounded(grep);
  const after = (await effectRows(fx, h.attemptId)).length;
  return { outcome, rowsAdded: after - before };
}

test('a multi-page grep with a concurrent working rename and a Collections removal between statements returns no duplicate and no miss', async () => {
  const bodies: Record<string, string> = {};
  const name = (i: number) => `lore/d${String(i).padStart(3, '0')}.md`;
  for (let i = 0; i < 520; i++) {
    bodies[name(i)] = `aab ${String(i)}`;
  }
  // One batch carries at most 256 changes: seed 200, add the rest in editions, then pin the set to the last.
  const h = await openWorking(fx, {
    base: Object.fromEntries(Object.entries(bodies).slice(0, 200)),
  });
  let edition = h.base.edition;
  for (const [from, to] of [
    [200, 400],
    [400, 520],
  ] as const) {
    const added = await applyBatch(fx.runtime, h.owner, {
      collectionId: h.base.collectionId,
      operationId: crypto.randomUUID(),
      baseEdition: edition,
      changes: Array.from({ length: to - from }, (_, k) => {
        const path = name(from + k);
        const body = bodies[path];
        assert.ok(body !== undefined, path);
        return {
          kind: 'create' as const,
          path,
          title: path,
          mediaType: 'text/markdown',
          body,
        };
      }),
    });
    assert.equal(added.kind, 'committed', JSON.stringify(added));
    edition = added.edition;
    for (const c of added.changed) {
      (h.base.documents as Map<string, never>).set(c.path, {
        documentId: c.documentId,
      } as never);
    }
  }
  await migrate(`update working_set set base_edition = $2 where id = $1`, [
    h.setId,
    edition,
  ]);
  await h.mount().fs.writeFile('w/a-hit.md', 'aaab');
  await h.mount().fs.writeFile('w/cat.md', SLOW.body);
  const grep = settle(
    runGrep(h, { pattern: SLOW.pattern, deadlineMs: 4000, maxResults: 1000 }),
  );
  const probe = await waitForMatching(fx, 500);
  assert.equal(probe.has_xmin, true, 'the read holds one snapshot');
  // Rename the matched working document and close a base version (the Collections prune) mid-grep.
  await h.mount().fs.moveFile('w/a-hit.md', 'w/z-renamed.md');
  interface VersionIdRow extends Record<string, unknown> {
    id: string;
  }
  const versionRows = await migrate<VersionIdRow>(
    `select v.version_id as id from collection_document_version v
     where v.collection_id = $1 and v.path = 'lore/d000.md' and v.to_edition is null`,
    [h.base.collectionId],
  ).catch(async () =>
    migrate<VersionIdRow>(
      `select v.id as id from collection_document_version v
       where v.collection_id = $1 and v.path = 'lore/d000.md' and v.to_edition is null`,
      [h.base.collectionId],
    ),
  );
  const version = headRow(versionRows, 'collection document version');
  const removedBase = h.base.documents.get('lore/d000.md');
  assert.ok(removedBase);
  const removed = await applyBatch(fx.runtime, h.owner, {
    collectionId: h.base.collectionId,
    operationId: crypto.randomUUID(),
    baseEdition: edition,
    changes: [
      {
        kind: 'remove',
        documentId: removedBase.documentId,
        expectedVersionId: version.id,
      },
    ],
  });
  assert.equal(removed.kind, 'committed');
  const out = await bounded(grep);
  assert.ok(out.ok, String(!out.ok && out.error));
  const paths = out.value.matches.map((m) => m.path);
  assert.equal(new Set(paths).size, paths.length, 'no duplicate');
  assert.deepEqual(
    [...paths].sort(),
    [...Object.keys(bodies), 'w/a-hit.md'].sort(),
    'exactly the snapshot: every base path including the removed one, the pre-rename working path',
  );
  assert.equal(out.value.incomplete, 'deadline'); // the catastrophic body stopped the scan
});

test('a revocation committed during a grep makes its effect transaction deny: no result, no effect row', async () => {
  const h = await openWorking(fx);
  const { outcome, rowsAdded } = await duringMatching(h, async () => {
    // The revocation is not blocked: the grep holds no member lock while matching.
    await migrate(
      `update story_member set can_play = false where story_id = $1 and user_id = $2`,
      [h.storyId, h.owner.userId],
    );
  });
  if (outcome.ok) {
    assert.fail('expected denied grep');
  }
  assert.ok(outcome.error instanceof AuthorityDenied, String(outcome.error));
  assert.equal(rowsAdded, 0);
});

test('a seal-like attempt-row update proceeds while a grep is matching; the grep then returns denied and no result', async () => {
  const h = await openWorking(fx);
  const { outcome, rowsAdded } = await duringMatching(h, async () => {
    const started = performance.now();
    await migrate(
      `update story_play_attempt set status = 'sealed' where id = $1`,
      [h.attemptId],
    );
    assert.ok(
      performance.now() - started < 1500,
      'the seal did not wait for the grep',
    );
  });
  if (outcome.ok) {
    assert.fail('expected denied grep');
  }
  assert.ok(outcome.error instanceof AuthorityDenied, String(outcome.error));
  assert.equal(rowsAdded, 0);
});

test('a fence failure at the effect transaction (foreign executor) returns denied and no result', async () => {
  const h = await openWorking(fx);
  const { outcome, rowsAdded } = await duringMatching(h, async () => {
    await migrate(
      `update story_play_attempt set executor_ref = 'someone-else' where id = $1`,
      [h.attemptId],
    );
  });
  if (outcome.ok) {
    assert.fail('expected denied grep');
  }
  assert.ok(outcome.error instanceof AuthorityDenied, String(outcome.error));
  assert.equal(rowsAdded, 0);
});

test('concurrent reads do not block each other: two reads wait only on the data relation, never on a row lock', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('a.md', 'alpha');
  const hold = await holdTableLock(fx, 'working_file');
  let results;
  try {
    const a = settle(h.mount().fs.readFile('a.md'));
    const b = settle(h.mount().fs.readFile('a.md'));
    await waitForBlocked(fx, 2);
    interface LockWaitRow extends Record<string, unknown> {
      locktype: string;
      relation: string;
    }
    const waits = await withSuperuser(fx, (c) =>
      queryRows<LockWaitRow>(
        c,
        `select l.locktype, l.relation::regclass::text as relation
           from pg_locks l join pg_stat_activity a on a.pid = l.pid
           where not l.granted and a.usename = 'game_runtime'`,
      ),
    );
    assert.equal(waits.length, 2);
    for (const w of waits) {
      assert.equal(
        w.locktype,
        'relation',
        'neither read waits on a row/tuple lock held by the other',
      );
      assert.equal(w.relation, 'working_file');
    }
    await hold.release();
    results = await bounded(Promise.all([a, b]));
  } finally {
    await hold.release();
  }
  assert.deepEqual(
    results.map((r) => r.ok && r.value),
    ['alpha', 'alpha'],
  );
});

test("a revocation waits at most one read statement: it is bounded by that read's remaining deadline", async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('a.md', 'alpha');
  const hold = await holdTableLock(fx, 'working_file');
  const reader = directMount(h, { deadlineMs: 1500 });
  const revoker = new Client({ connectionString: fx.migratorUrl });
  await revoker.connect();
  try {
    const started = performance.now();
    const read = settle(reader.fs.readFile('a.md'));
    await waitForBlocked(fx, 1); // the read holds the member row FOR SHARE and waits on the data
    const revoked = revoker
      .query(
        `update story_member set can_play = false where story_id = $1 and user_id = $2`,
        [h.storyId, h.owner.userId],
      )
      .then(() => performance.now());
    await waitForBlocked(fx, 2); // the revocation waits behind the read's share lock
    const readResult = await bounded(read);
    const readEnded = performance.now();
    const revokedAt = await bounded(revoked);
    assert.equal(
      readResult.ok,
      false,
      'the stalled read ended by its statement deadline',
    );
    assert.ok(readEnded - started >= 1000 && readEnded - started < 4000);
    assert.ok(
      revokedAt - readEnded < 1500,
      'the revocation committed as soon as the read statement ended',
    );
  } finally {
    await hold.release();
    await revoker.end();
  }
  await assert.rejects(h.mount().fs.readFile('a.md'), AuthorityDenied);
});

test('FK inserts referencing the attempt are not blocked by the write fence, while a second fence is', async () => {
  const h = await openWorking(fx);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held: () => void = () => undefined;
  const isHeld = new Promise<void>((resolve) => {
    held = resolve;
  });
  const holder = settle(
    fx.runtime.transaction(async (tx) => {
      await createFence(identityOf(h))(tx);
      held();
      await gate;
    }),
  );
  try {
    await isHeld;
    const started = performance.now();
    await migrate(
      `insert into story_play_tool_effect (attempt_id, effect_key, ordinal, tool_name, tool_version, input_digest, effective_input_digest, status)
       values ($1, 'fk-probe', 9001, 't', '1', $2, $2, 'ok')`,
      [h.attemptId, sha256('x')],
    );
    assert.ok(performance.now() - started < 1500);
    await assert.rejects(
      migrate(
        `select 1 from story_play_attempt where id = $1 for no key update`,
        [h.attemptId],
      ),
      (e: { code?: string }) => e.code === '55P03',
    );
  } finally {
    release();
    assert.equal((await bounded(holder)).ok, true);
  }
});

test('AUTHZ-Q1: every provider operation refuses a non-member, a foreign executor and a revoked play right, and changes nothing', async () => {
  const h = await openWorking(fx, {
    base: { 'lore/a.md': 'A body' },
    participant: { userId: 'bob', caps: [false, true, true] },
  });
  // Positive control: a member with play may write.
  await directMount(h, { identity: { userId: 'bob' } }).fs.writeFile(
    'bob.md',
    'hi',
  );
  await migrate(
    `update story_member set can_play = false where story_id = $1 and user_id = 'bob'`,
    [h.storyId],
  );
  const variants: [string, Partial<ReturnType<typeof identityOf>>][] = [
    ['non-member', { userId: 'mallory' }],
    ['foreign executor', { executorRef: 'exec-foreign' }],
    ['revoked play', { userId: 'bob' }],
  ];
  interface CountRow extends Record<string, unknown> {
    n: number;
  }
  const revisionCount = async () => {
    const counts = await migrate<CountRow>(
      `select count(*)::int as n from story_play_working_revision where working_set_id = $1`,
      [h.setId],
    );
    return headRow(counts, 'revision count').n;
  };
  const revisionsBefore = await revisionCount();
  const effectsBefore = (await effectRows(fx, h.attemptId)).length;
  for (const [name, identity] of variants) {
    const m = () => directMount(h, { identity });
    const operations: [string, () => Promise<unknown>][] = [
      ['readFile', () => m().fs.readFile('lore/a.md')],
      ['stat', () => m().fs.stat('lore/a.md')],
      ['exists', () => m().fs.exists('lore/a.md')],
      ['readdir', () => m().fs.readdir('/')],
      ['writeFile new', () => m().fs.writeFile('n.md', 'x')],
      ['writeFile base', () => m().fs.writeFile('lore/a.md', 'x')],
      ['deleteFile', () => m().fs.deleteFile('lore/a.md')],
      ['moveFile', () => m().fs.moveFile('lore/a.md', 'lore/b.md')],
      ['discard', () => m().discard({ path: 'bob.md' })],
      ['grep', () => runGrep(h, { pattern: 'body', identity })],
    ];
    for (const [op, run] of operations) {
      await assert.rejects(run(), AuthorityDenied, `${name}: ${op}`);
    }
  }
  assert.equal(
    await revisionCount(),
    revisionsBefore,
    'no revision appended by a denied operation',
  );
  assert.equal(
    (await effectRows(fx, h.attemptId)).length,
    effectsBefore,
    'no effect row recorded by a denied operation',
  );
  // The owner is unaffected.
  assert.equal(await h.mount().fs.readFile('lore/a.md'), 'A body');
});

test('R3 / R1-10: resolveWorkingEffect after sealing, and its own authority checks', async () => {
  const h = await openWorking(fx, {
    participant: { userId: 'bob', caps: [false, true, true] },
  });
  const base = {
    attemptId: h.attemptId,
    executorRef: h.executorRef,
    userId: h.owner.userId,
  };
  const kept = { effectKey: 'rk-1', intentSha256: sha256('ri-1') };
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, { ...base, ...kept }),
    { kind: 'not-found' },
  );
  await h
    .mount(undefined, { effectKey: 'rk-1', intent: 'ri-1' })
    .fs.writeFile('r.md', 'one');
  const stored = await resolveWorkingEffect(fx.runtime, { ...base, ...kept });
  assert.equal(stored.kind, 'stored');
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, {
      ...base,
      effectKey: 'rk-1',
      intentSha256: sha256('other'),
    }),
    { kind: 'held' },
  );
  await migrate(
    `update story_play_attempt set status = 'sealed' where id = $1`,
    [h.attemptId],
  );
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, {
      ...base,
      effectKey: 'rk-never',
      intentSha256: sha256('z'),
    }),
    { kind: 'known-no-effect' },
  );
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, { ...base, ...kept }),
    stored,
    'a stored receipt still resolves after sealing',
  );
  await assert.rejects(
    h.mount().fs.writeFile('after.md', 'x'),
    AuthorityDenied,
    'a write after sealing is refused',
  );
  for (const bad of [{ executorRef: 'exec-foreign' }, { userId: 'mallory' }]) {
    await assert.rejects(
      resolveWorkingEffect(fx.runtime, { ...base, ...bad, ...kept }),
      AuthorityDenied,
    );
  }
  await migrate(
    `update story_member set can_play = false where story_id = $1 and user_id = 'bob'`,
    [h.storyId],
  );
  await assert.rejects(
    resolveWorkingEffect(fx.runtime, { ...base, userId: 'bob', ...kept }),
    AuthorityDenied,
  );
});

test('R1-1: a removal is selected by its base path and a replacement at the same path is a different document', async () => {
  const h = await openWorking(fx, {
    base: { 'lore/a.md': 'old', 'lore/b.md': 'bee' },
  });
  const loreA = h.base.documents.get('lore/a.md');
  assert.ok(loreA);
  const baseId = loreA.documentId;
  await h.mount().fs.deleteFile('lore/a.md');
  const capture = (
    selection: Parameters<typeof captureSelected>[2],
  ): Promise<CapturedChange[]> =>
    fx.runtime.transaction((tx) => captureSelected(tx, h.setId, selection));
  const removal = headRow(
    await capture([{ removed: 'lore/a.md' }]),
    'removal capture',
  );
  assert.equal(removal.kind, 'removed');
  assert.equal(removal.documentId, baseId);
  assert.equal(removal.path, null);
  await assert.rejects(
    capture([{ path: '/story/lore/a.md' }]),
    (e) => e instanceof CaptureRefusal && e.code === 'no-change',
  );
  await assert.rejects(
    capture([{ removed: 'lore/b.md' }]),
    (e) => e instanceof CaptureRefusal && e.code === 'not-removed',
  );
  // A replacement document at the freed path.
  await h.mount().fs.writeFile('lore/a.md', 'new');
  const both = await capture([
    { removed: 'lore/a.md' },
    { path: '/story/lore/a.md' },
  ]);
  assert.equal(both.length, 2);
  const removedCapture = headRow(both, 'removed capture in pair');
  const addedCapture = both[1];
  assert.ok(addedCapture);
  assert.equal(removedCapture.documentId, baseId);
  assert.notEqual(
    addedCapture.documentId,
    baseId,
    'selection by path picks the replacement, not the removed base document',
  );
  assert.equal(addedCapture.kind, 'added');
  const changes = await fx.runtime.transaction((tx) =>
    listChanges(tx, h.setId),
  );
  assert.equal(changes.filter((c) => c.kind === 'removed').length, 1);
});

test('R1-2: after read, edit and discard, a write with the original token 0 is refused', async () => {
  const h = await openWorking(fx, { base: { 'lore/a.md': 'A body' } });
  const m = h.mount().fs;
  const token0 = (await m.stat('lore/a.md')).modifiedAt;
  assert.equal(token0.getTime(), 0);
  await m.writeFile('lore/a.md', 'edited', { expectedMtime: token0 });
  await h.mount().discard({ path: 'lore/a.md' });
  await assert.rejects(
    h.mount().fs.writeFile('lore/a.md', 'again', { expectedMtime: token0 }),
    StaleFileError,
  );
  const after = (await h.mount().fs.stat('lore/a.md')).modifiedAt;
  assert.ok(
    after.getTime() > 1,
    'the discarded row keeps its revision as the token',
  );
  await h.mount().fs.writeFile('lore/a.md', 'again', { expectedMtime: after });
  assert.equal(await h.mount().fs.readFile('lore/a.md'), 'again');
});

test('an 8 MiB working body is searched and ranked within the 5 s deadline', async () => {
  const h = await openWorking(fx);
  const line =
    'the ancient citadel stood above the frosted harbors while a dragon slept\n';
  let text = '';
  while (text.length + line.length <= 8 * 1024 * 1024) {
    text += line;
  }
  text += 'x'.repeat(8 * 1024 * 1024 - text.length);
  assert.equal(Buffer.byteLength(text), 8 * 1024 * 1024);
  await h.mount().fs.writeFile('big.md', text);
  const grepStart = performance.now();
  const out = await runGrep(h, { pattern: 'dragon slept', maxResults: 5 });
  assert.ok(performance.now() - grepStart < 5000);
  assert.equal(out.matches.length, 5);
  assert.ok(
    out.incomplete === 'result-limit' || out.incomplete === null,
    String(out.incomplete),
  );
  const stored = await h.mount().fs.readFile('big.md');
  const rankStart = performance.now();
  const ranked = await fx.runtime.transaction(async (tx) => {
    await tx.execute(sql`select set_config('statement_timeout', '5000', true)`);
    return rankWorkingBodies(
      tx,
      [{ id: 'b', text: stored as string }],
      'dragon harbors',
    );
  });
  assert.ok(performance.now() - rankStart < 5000);
  if (ranked.kind !== 'ok') {
    assert.fail(JSON.stringify(ranked).slice(0, 200));
  }
  assert.equal(ranked.ranked.length, 1);
});
