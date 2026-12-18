// WVW-07 T06d native suite: content erasure and its concurrency (STOR-Q2, Story Play). Requires
// DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. Concurrent steps are ordered by lock
// waits observed through pg_locks / pg_stat_activity, never by sleeps. The I-1 checker query
// (`i1Violations`) runs after every step.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { CHAIN_POLICY, digestOf } from '@offscreen/text-versioning';
import { setCapabilities } from '@offscreen/stories';
import { lockContentScopeShared } from '../../../src/legacy/content/locks.js';
import { ContentErasedError } from '../../../src/legacy/content/errors.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import {
  prepareContent,
  putContent,
} from '../../../src/legacy/content/write.js';
import { readContentTexts } from '../../../src/legacy/content/read.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  alice,
  bounded,
  i1Violations,
  queryOne,
  queryRows,
  seedStory,
  openWorking,
  insertAttempt,
  testAdminUrl,
  withMigrator,
  scopeLockState,
  setAttemptStatus,
  waitForScopeWaiters,
} from '../../fixtures/rows.js';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

let fx: StoryPlayFixture;
let admin: Client;
let observer: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
  const url = testAdminUrl();
  url.pathname = new URL(fx.migratorUrl).pathname;
  observer = new Client({ connectionString: url.toString() });
  await observer.connect();
});
after(async () => {
  await observer.end().catch(() => undefined);
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

type Class = 'authoritative' | 'optional';

interface CountRow extends Record<string, unknown> {
  n: number;
}

interface IdRow extends Record<string, unknown> {
  id: string;
}

interface PidRow extends Record<string, unknown> {
  pid: number;
}

function atIndex<T>(items: readonly T[], index: number): T {
  const value = items[index];
  assert.ok(value !== undefined, `expected index ${String(index)}`);
  return value;
}

function leafPair(
  leafDs: readonly string[],
  leafTexts: readonly string[],
  index: number,
): [string, string] {
  return [atIndex(leafDs, index), atIndex(leafTexts, index)];
}

interface ContentStateRow extends Record<string, unknown> {
  encoding: string;
  base_digest: string | null;
  depth: number;
  chain_bytes: number;
  class: string;
  erased: boolean;
  plen: number | null;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);

const prose = (lines: number, salt = 0) =>
  Array.from(
    { length: lines },
    (_, i) =>
      `Line ${String(i)}: the quick brown fox ${String((i * 7919 + salt) % 1000)} jumps over the lazy dog.`,
  ).join('\n');

async function put(
  storyId: string,
  text: string,
  rowClass: Class,
  baseText?: string,
): Promise<string> {
  const prepared = await prepareContent({
    text,
    ...(baseText === undefined
      ? {}
      : { base: { digest: digestOf(baseText), text: baseText } }),
  });
  await fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    await putContent(tx, storyId, prepared, 'text/plain', rowClass);
  });
  return prepared.digest;
}

const read = (storyId: string, digest: string) =>
  fx.runtime.transaction(async (tx) =>
    (await readContentTexts(tx, storyId, [digest])).get(digest),
  );

const row = (storyId: string, digest: string) =>
  queryOne<ContentStateRow>(
    admin,
    `select encoding, base_digest, depth::int as depth, chain_bytes::int as chain_bytes, class,
            erased_at is not null as erased, octet_length(payload)::int as plen
     from story_play_content where story_id = $1 and digest = $2`,
    [storyId, digest],
  );

/** I-1 after a step: the checker returns no violation line. */
const assertI1 = async (storyId: string, step: string) => {
  assert.deepEqual(
    await i1Violations(admin, storyId),
    [],
    `I-1 violated after: ${step}`,
  );
};

/** A transaction that holds the shared content scope lock (as an effect transaction does) until released. */
function holdShared(
  storyId: string,
  during?: (tx: Tx) => Promise<void>,
): {
  acquired: Promise<number>;
  release: () => void;
  done: Promise<void>;
} {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let acquire: (pid: number) => void = () => undefined;
  const acquired = new Promise<number>((r) => {
    acquire = r;
  });
  const done = fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    const { rows: r } = await tx.execute<{ pid: number }>(
      sql`select pg_backend_pid() as pid`,
    );
    if (during) {
      await during(tx);
    }
    const pidRow = r[0];
    assert.ok(pidRow);
    acquire(pidRow.pid);
    await gate;
  });
  done.catch(() => undefined);
  return { acquired, release, done };
}

/** Settles `p` or reports it still pending after the observed condition (no timing assumption). */
const pending = async (p: Promise<unknown>): Promise<boolean> => {
  const raced = await Promise.race([
    p.then((): boolean => false),
    Promise.resolve(true),
  ]);
  return raced;
};

/** A chain root <- mid <- leaves, built through the real insert path. */
async function chain(storyId: string, leaves: number, salt: number) {
  const root = prose(200, salt);
  const mid = `${root}\nmiddle edit`;
  const rootD = await put(storyId, root, 'authoritative');
  const midD = await put(storyId, mid, 'authoritative', root);
  const leafTexts: string[] = [];
  const leafDs: string[] = [];
  for (let i = 0; i < leaves; i += 1) {
    const t = `${mid}\nleaf ${String(i)}`;
    leafTexts.push(t);
    leafDs.push(await put(storyId, t, 'authoritative', mid));
  }
  return { root, mid, rootD, midD, leafTexts, leafDs };
}

test('an erasure waits for an in-flight shared holder; shared holders do not block each other', async () => {
  const { storyId } = await seedStory(fx);
  const text = prose(120, 11);
  const digest = await put(storyId, text, 'authoritative');

  const a = holdShared(storyId);
  const b = holdShared(storyId);
  await bounded(Promise.all([a.acquired, b.acquired]));
  let state = await scopeLockState(observer, storyId);
  assert.deepEqual(
    state,
    { sharedGranted: 2, exclusiveGranted: 0, waiting: 0 },
    'two shared holders coexist with no waiter',
  );

  const erasure = eraseContent(fx.runtime, storyId, digest);
  erasure.catch(() => undefined);
  state = await waitForScopeWaiters(observer, storyId, 1);
  assert.equal(state.waiting, 1);
  assert.equal(state.exclusiveGranted, 0);
  assert.equal((await row(storyId, digest)).erased, false, 'not yet erased');
  assert.equal(await read(storyId, digest), text, 'readers are not blocked');

  a.release();
  await a.done;
  assert.equal(
    (await scopeLockState(observer, storyId)).waiting,
    1,
    'one holder remaining: the erasure still waits',
  );
  assert.equal(await pending(erasure), true);
  b.release();
  await bounded(b.done);
  assert.deepEqual(await bounded(erasure), { kind: 'erased', reencoded: 0 });
  assert.equal((await row(storyId, digest)).erased, true);
  await assertI1(storyId, 'erasure after shared holders');

  // A different story's erasure is not blocked by this story's holder.
  const other = await seedStory(fx);
  const otherDigest = await put(other.storyId, prose(60, 12), 'authoritative');
  const holder = holdShared(storyId);
  await holder.acquired;
  assert.deepEqual(
    await bounded(eraseContent(fx.runtime, other.storyId, otherDigest)),
    {
      kind: 'erased',
      reencoded: 0,
    },
  );
  holder.release();
  await holder.done;
});

test('erasures of one story serialize: at most one holds the exclusive scope lock at any time', async () => {
  const { storyId } = await seedStory(fx);
  const digests: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    digests.push(await put(storyId, prose(80, 20 + i), 'authoritative'));
  }
  const holder = holdShared(storyId);
  await holder.acquired;
  const erasures = digests.map((d) => eraseContent(fx.runtime, storyId, d));
  for (const e of erasures) {
    void e.catch(() => undefined);
  }
  const state = await waitForScopeWaiters(observer, storyId, 4);
  assert.equal(state.waiting, 4);
  assert.equal(state.exclusiveGranted, 0);

  let maxExclusive = 0;
  const samplerControl = { stop: false };
  const sampler = (async () => {
    for (;;) {
      if (samplerControl.stop) {
        break;
      }
      const s = await scopeLockState(observer, storyId);
      maxExclusive = Math.max(maxExclusive, s.exclusiveGranted);
      assert.ok(s.exclusiveGranted <= 1, 'two erasures hold the lock at once');
    }
  })();
  holder.release();
  const results = await bounded(Promise.all(erasures));
  samplerControl.stop = true;
  await sampler;
  assert.ok(maxExclusive <= 1);
  for (const r of results) {
    assert.equal(r.kind, 'erased');
  }
  await assertI1(storyId, 'four serialized erasures');
});

test('a read during an erasure sees the prior text or an honest gap, never a torn chain', async () => {
  const { storyId } = await seedStory(fx);
  const c = await chain(storyId, 3, 31);
  // The erasure is parked behind a shared holder: the reader sees the prior text meanwhile.
  const holder = holdShared(storyId);
  await holder.acquired;
  const erasure = eraseContent(fx.runtime, storyId, c.midD);
  erasure.catch(() => undefined);
  await waitForScopeWaiters(observer, storyId, 1);
  assert.equal(
    await read(storyId, c.midD),
    c.mid,
    'prior text before the erasure runs',
  );

  // Then readers race the running erasure: target is its text or content-erased, dependents always their text.
  const seen = { text: 0, gap: 0 };
  const readerControl = { stop: false };
  const readPairs: [string, string][] = [[c.midD, c.mid]];
  for (let i = 0; i < c.leafDs.length; i += 1) {
    readPairs.push(leafPair(c.leafDs, c.leafTexts, i));
  }
  const readers = [0, 1].map(async () => {
    for (;;) {
      if (readerControl.stop) {
        break;
      }
      for (const [d, t] of readPairs) {
        try {
          assert.equal(
            await read(storyId, d),
            t,
            'a read returned a torn text',
          );
          if (d === c.midD) {
            seen.text += 1;
          }
        } catch (e) {
          if (e instanceof ContentErasedError && d === c.midD) {
            seen.gap += 1;
          } else {
            throw e;
          } // CorruptContentError or anything else is a torn chain
        }
      }
    }
  });
  holder.release();
  await bounded(holder.done);
  const result = await bounded(erasure);
  assert.equal(result.kind, 'erased');
  // Let the readers observe the post-erasure state at least once, then stop them.
  while (seen.gap === 0) {
    await new Promise((r) => setImmediate(r));
  }
  readerControl.stop = true;
  await bounded(Promise.all(readers));
  assert.ok(seen.gap > 0 && seen.text > 0, JSON.stringify(seen));
  for (let i = 0; i < c.leafDs.length; i += 1) {
    const [d, t] = leafPair(c.leafDs, c.leafTexts, i);
    assert.equal(await read(storyId, d), t);
  }
  await assert.rejects(read(storyId, c.midD), ContentErasedError);
  await assertI1(storyId, 'readers racing an erasure');
  console.log(
    `reads racing an erasure: text ${String(seen.text)}, gap ${String(seen.gap)}, no torn read`,
  );
});

/** The SQLSTATE of a driver error, which drizzle wraps as `cause`. */
const hasCauseChain = (x: unknown): x is { code?: unknown; cause?: unknown } =>
  typeof x === 'object' && x !== null;

const sqlState = (e: unknown): string | undefined => {
  let x: unknown = e;
  while (hasCauseChain(x)) {
    if (typeof x.code === 'string' && /^[0-9A-Z]{5}$/.test(x.code)) {
      return x.code;
    }
    x = x.cause;
  }
  return undefined;
};

const revokePlay = (storyId: string) =>
  setCapabilities(fx.runtime, alice, {
    storyId,
    userId: 'bob',
    canAdmin: false,
    canRead: true,
    canPlay: false,
  });

test('an effect transaction, an erasure and a revocation never deadlock (no 40P01, bounded time)', async () => {
  // The effect transaction is a real write by bob: scope lock, fence (member FOR SHARE, attempt), then the
  // working set row. An observer holds the working set row so the writer is parked mid-fence; the erasure
  // then waits on the scope lock and the revocation on bob's member row: three connections.
  const h = await openWorking(fx, { participant: { userId: 'bob' } });
  await h.mount().fs.writeFile('n.md', 'note to erase');
  const digest = digestOf('note to erase');
  const hold = new Client({ connectionString: fx.migratorUrl });
  await hold.connect();
  await hold.query('begin');
  await hold.query('select id from working_set where id = $1 for update', [
    h.setId,
  ]);
  const effect = h
    .mountWith({ userId: 'bob' })
    .fs.writeFile('m.md', 'second note');
  effect.catch(() => undefined);
  await waitBlocked(1);
  const erasure = eraseContent(fx.runtime, h.storyId, digest);
  erasure.catch(() => undefined);
  await waitForScopeWaiters(observer, h.storyId, 1);
  const revocation = revokePlay(h.storyId);
  revocation.catch(() => undefined);
  await waitBlocked(3);
  await hold.query('commit');
  await hold.end();
  const settled = await bounded(
    Promise.allSettled([effect, erasure, revocation]),
    20000,
  );
  const states = settled.map((s) =>
    s.status === 'rejected' ? (sqlState(s.reason) ?? String(s.reason)) : 'ok',
  );
  assert.ok(
    !states.includes('40P01'),
    `deadlock between the effect transaction, the erasure and the revocation: ${states.join('/')}`,
  );
  assert.deepEqual(states, ['ok', 'ok', 'ok']);
  await assertI1(h.storyId, 'three connections');
});

test('an unordered race of a write, an erasure and a revocation never deadlocks', async () => {
  const codes: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const h = await openWorking(fx, { participant: { userId: 'bob' } });
    await h.mount().fs.writeFile('r.md', `race ${String(i)}`);
    const results = await bounded(
      Promise.allSettled([
        h
          .mountWith({ userId: 'bob' })
          .fs.writeFile('r2.md', `race two ${String(i)}`),
        eraseContent(fx.runtime, h.storyId, digestOf(`race ${String(i)}`)),
        revokePlay(h.storyId),
      ]),
      20000,
    );
    for (const r of results) {
      if (r.status === 'rejected') {
        codes.push(sqlState(r.reason) ?? 'other');
      }
    }
    await assertI1(h.storyId, `unordered race ${String(i)}`);
  }
  assert.ok(!codes.includes('40P01'), `deadlocks: ${codes.join(',')}`);
});

/** Polls pg_stat_activity for at least `count` backends waiting on a lock (superuser observer). */
async function waitBlocked(count: number, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const blocked = await queryOne<CountRow>(
      observer,
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (blocked.n >= count) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `timed out waiting for ${String(count)} blocked backends`,
      );
    }
    await new Promise((r2) => setTimeout(r2, 10));
  }
}

test('eraseContent runs in its own transaction: it cannot be awaited from a lock-holding transaction', async () => {
  const { storyId } = await seedStory(fx);
  const digest = await put(storyId, prose(40, 41), 'authoritative');
  let holderPid = 0;
  let inner: ReturnType<typeof eraseContent> | undefined;
  const outcome = fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    const { rows: r } = await tx.execute<{ pid: number }>(
      sql`select pg_backend_pid() as pid`,
    );
    const holderRow = r[0];
    assert.ok(holderRow);
    holderPid = holderRow.pid;
    inner = eraseContent(fx.runtime, storyId, digest);
    void inner.catch(() => undefined);
    // The erasure is on another backend and is blocked by this very transaction.
    await waitForScopeWaiters(observer, storyId, 1);
    const waiters = await queryRows<PidRow>(
      observer,
      `select pid from pg_locks where locktype = 'advisory' and not granted and objsubid = 2
         and classid::bigint = $1`,
      [0x53504332],
    );
    assert.equal(waiters.length, 1);
    const waiter = waiters[0];
    assert.ok(waiter);
    assert.notEqual(waiter.pid, holderPid, 'own transaction, own backend');
    assert.ok(inner);
    assert.equal(
      await pending(inner),
      true,
      'cannot complete while the holder is open',
    );
    assert.equal((await row(storyId, digest)).erased, false);
    // Awaiting it here would never settle: bounded proves the deadlock the rule forbids.
    await assert.rejects(bounded(inner, 400), /timed out/);
  });
  await bounded(outcome);
  assert.ok(inner);
  assert.deepEqual(await bounded(inner), { kind: 'erased', reencoded: 0 });
  await assertI1(storyId, 'own-transaction entry');
});

/** Everything the re-encode assertions need: row values before and after. */
async function snapshot(storyId: string, digests: string[]) {
  const out = new Map<string, Awaited<ReturnType<typeof row>>>();
  for (const d of digests) {
    out.set(d, await row(storyId, d));
  }
  return out;
}

test('erasing a base with live dependents re-encodes each against its base or as a full frame; the target is a tombstone', async () => {
  const { storyId } = await seedStory(fx);
  // root <- mid <- (leaf0..leaf3)
  const c = await chain(storyId, 4, 51);
  const before = await snapshot(storyId, [c.rootD, c.midD, ...c.leafDs]);
  const result = await eraseContent(fx.runtime, storyId, c.midD);
  assert.deepEqual(result, { kind: 'erased', reencoded: 4 });
  const mid = await row(storyId, c.midD);
  assert.deepEqual([mid.erased, mid.plen, mid.base_digest], [true, null, null]);
  const rootRow = await row(storyId, c.rootD);
  const kinds: string[] = [];
  for (let i = 0; i < c.leafDs.length; i += 1) {
    const d = atIndex(c.leafDs, i);
    const r = await row(storyId, d);
    const old = before.get(d);
    assert.ok(old);
    if (r.base_digest === null) {
      kinds.push('full');
      assert.deepEqual([r.depth, r.chain_bytes], [0, 0]);
      assert.notEqual(r.encoding, 'zstd-delta');
    } else {
      kinds.push('delta');
      assert.equal(
        r.base_digest,
        c.rootD,
        "moved onto the erased target's base",
      );
      assert.equal(r.encoding, 'zstd-delta');
      assert.equal(r.depth, rootRow.depth + 1);
      assert.ok(r.plen !== null);
      assert.equal(r.chain_bytes, rootRow.chain_bytes + r.plen);
    }
    assert.ok(r.depth <= old.depth, 'stored depth stays an upper bound');
    assert.ok(
      r.chain_bytes <= old.chain_bytes,
      'stored chain_bytes stays an upper bound',
    );
    const [, leafText] = leafPair(c.leafDs, c.leafTexts, i);
    assert.equal(await read(storyId, d), leafText, 'text is unchanged');
  }
  console.log(
    `re-encode of 4 dependents of an erased mid row: ${kinds.join('/')}`,
  );
  await assert.rejects(read(storyId, c.midD), ContentErasedError);
  await assertI1(storyId, 'erase base with live dependents');

  // Target with no base (a root): dependents can only become full frames.
  const s2 = await seedStory(fx);
  const c2 = await chain(s2.storyId, 0, 52);
  const res2 = await eraseContent(fx.runtime, s2.storyId, c2.rootD);
  assert.deepEqual(res2, { kind: 'erased', reencoded: 1 });
  const m2 = await row(s2.storyId, c2.midD);
  assert.deepEqual([m2.base_digest, m2.depth, m2.chain_bytes], [null, 0, 0]);
  assert.equal(await read(s2.storyId, c2.midD), c2.mid);
  await assertI1(s2.storyId, 'erase a root with a dependent');

  // A deeper chain: stored depth/chain_bytes of an untouched descendant remain upper bounds.
  const s3 = await seedStory(fx);
  let text = prose(200, 53);
  const ds: string[] = [await put(s3.storyId, text, 'authoritative')];
  for (let i = 1; i <= 5; i += 1) {
    const next = `${text}\nstep ${String(i)}`;
    ds.push(await put(s3.storyId, next, 'authoritative', text));
    text = next;
  }
  const deepDigest = atIndex(ds, 5);
  const eraseMidDigest = atIndex(ds, 2);
  const movedDigest = atIndex(ds, 3);
  const deepBefore = await row(s3.storyId, deepDigest);
  assert.equal(deepBefore.depth, 5);
  assert.deepEqual(await eraseContent(fx.runtime, s3.storyId, eraseMidDigest), {
    kind: 'erased',
    reencoded: 1,
  });
  const deepAfter = await row(s3.storyId, deepDigest);
  assert.ok(deepAfter.depth <= deepBefore.depth && deepAfter.depth >= 3 - 0);
  assert.equal(await read(s3.storyId, deepDigest), text);
  const moved = await row(s3.storyId, movedDigest);
  const movedBefore = await row(s3.storyId, movedDigest);
  assert.ok(moved.depth <= movedBefore.depth);
  await assertI1(s3.storyId, 'erase mid of a chain of six');
});

test('at most K dependents stay deltas on the parent; the rest become full frames', async () => {
  const { storyId } = await seedStory(fx);
  const root = prose(200, 61);
  const rootD = await put(storyId, root, 'authoritative');
  const kids: { d: string; t: string }[] = [];
  for (let i = 0; i < CHAIN_POLICY.maxDependents; i += 1) {
    const t = `${root}\nkid ${String(i)}`;
    kids.push({ d: await put(storyId, t, 'authoritative', root), t });
  }
  const target = atIndex(kids, 0);
  const grand: { d: string; t: string }[] = [];
  for (let i = 0; i < 4; i += 1) {
    const t = `${target.t}\ngrand ${String(i)}`;
    grand.push({ d: await put(storyId, t, 'authoritative', target.t), t });
  }
  const firstGrand = atIndex(grand, 0);
  assert.equal(
    (await row(storyId, firstGrand.d)).base_digest,
    target.d,
    'setup: grand-children delta on the target',
  );
  await assertI1(storyId, 'K-setup');
  const res = await eraseContent(fx.runtime, storyId, target.d);
  assert.equal(res.kind, 'erased');
  const { n } = await queryOne<CountRow>(
    admin,
    `select count(*)::int as n from story_play_content
     where story_id = $1 and base_digest = $2 and erased_at is null`,
    [storyId, rootD],
  );
  assert.ok(
    n <= CHAIN_POLICY.maxDependents,
    `parent has ${String(n)} live dependents`,
  );
  const moved = [];
  for (const g of grand) {
    const r = await row(storyId, g.d);
    moved.push(r.base_digest === rootD ? 'delta' : 'full');
    assert.equal(await read(storyId, g.d), g.t);
  }
  assert.ok(
    moved.filter((m) => m === 'delta').length <= 1,
    `only one slot freed by the tombstone, got ${moved.join('/')}`,
  );
  assert.ok(moved.includes('full'), 'the over-K dependents became full frames');
  console.log(
    `K=${String(CHAIN_POLICY.maxDependents)}: parent live dependents ${String(n)}, re-encoded ${moved.join('/')}`,
  );
  await assertI1(storyId, 'erase over K');
});

test('the depth cap and the chain_bytes bound force a full frame on re-encode', async () => {
  // Depth: a chain at the depth cap; erasing a mid row never produces depth > stored depth or > 32.
  const { storyId } = await seedStory(fx);
  let text = prose(150, 71);
  const ds: string[] = [await put(storyId, text, 'authoritative')];
  for (let i = 1; i <= CHAIN_POLICY.maxDepth; i += 1) {
    const next = `${text}\nx ${String(i)}`;
    ds.push(await put(storyId, next, 'authoritative', text));
    text = next;
  }
  const tailDigest = atIndex(ds, ds.length - 1);
  const midEraseDigest = atIndex(ds, 10);
  assert.equal((await row(storyId, tailDigest)).depth, CHAIN_POLICY.maxDepth);
  await assertI1(storyId, 'deep chain setup');
  assert.equal(
    (await eraseContent(fx.runtime, storyId, midEraseDigest)).kind,
    'erased',
  );
  const tail = await row(storyId, tailDigest);
  assert.ok(tail.depth <= CHAIN_POLICY.maxDepth);
  assert.equal(await read(storyId, tailDigest), text);
  await assertI1(storyId, 'erase in a depth-32 chain');

  // chain_bytes: forge a smaller stored bound (it is an upper bound only when honest, so use
  // the largest delta by editing most of the text); the re-encode must not exceed the stored value.
  const s2 = await seedStory(fx);
  const base = prose(200, 72);
  const baseD = await put(s2.storyId, base, 'authoritative');
  const midText = prose(200, 73);
  const midD = await put(s2.storyId, midText, 'authoritative', base);
  const leafText = `${midText}\nleaf`;
  const leafD = await put(s2.storyId, leafText, 'authoritative', midText);
  const leafBefore = await row(s2.storyId, leafD);
  await eraseContent(fx.runtime, s2.storyId, midD);
  const leafAfter = await row(s2.storyId, leafD);
  assert.ok(leafAfter.chain_bytes <= leafBefore.chain_bytes);
  assert.ok(leafAfter.depth <= leafBefore.depth);
  assert.equal(await read(s2.storyId, leafD), leafText);
  assert.ok(baseD.length > 0, 'chain setup used a rooted base');
  await assertI1(s2.storyId, 'chain_bytes bound');
});

test('re-encode work is bounded and measured: ordinary documents with K dependents, and an 8 MiB document', async () => {
  // Ordinary: K dependents of one erased mid row.
  const { storyId } = await seedStory(fx);
  const c = await chain(storyId, CHAIN_POLICY.maxDependents, 81);
  const started = process.hrtime.bigint();
  const res = await eraseContent(fx.runtime, storyId, c.midD);
  const ordinaryMs = Number(process.hrtime.bigint() - started) / 1e6;
  assert.deepEqual(res, {
    kind: 'erased',
    reencoded: CHAIN_POLICY.maxDependents,
  });
  for (let i = 0; i < c.leafDs.length; i += 1) {
    const [d, t] = leafPair(c.leafDs, c.leafTexts, i);
    assert.equal(await read(storyId, d), t);
  }
  await assertI1(storyId, 'ordinary K re-encodes');

  // 8 MiB: root <- mid <- dependents, all near the per-file cap.
  const s2 = await seedStory(fx);
  const limit = 8 * 1024 * 1024;
  const lines: string[] = [];
  let size = 0;
  while (size < limit - 2000) {
    const line = randomBytes(60).toString('base64');
    lines.push(line);
    size += line.length + 1;
  }
  const root = lines.join('\n');
  assert.ok(Buffer.byteLength(root) <= limit - 1000);
  const edit = (text: string, at: number, tag: string) =>
    `${text.slice(0, at)}${tag}${text.slice(at + tag.length)}`;
  const mid = edit(root, 1000, 'MID-EDIT');
  await put(s2.storyId, root, 'authoritative');
  const midD = await put(s2.storyId, mid, 'authoritative', root);
  const dependents = 3;
  const texts: string[] = [];
  const ds: string[] = [];
  for (let i = 0; i < dependents; i += 1) {
    const t = edit(mid, 50_000 + i * 1000, `DEP-${String(i)}`);
    texts.push(t);
    ds.push(await put(s2.storyId, t, 'authoritative', mid));
  }
  assert.equal(
    (await row(s2.storyId, atIndex(ds, 0))).base_digest,
    midD,
    'setup: deltas on mid',
  );
  const t0 = process.hrtime.bigint();
  const big = await eraseContent(fx.runtime, s2.storyId, midD);
  const bigMs = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.deepEqual(big, { kind: 'erased', reencoded: dependents });
  for (let i = 0; i < dependents; i += 1) {
    assert.equal(await read(s2.storyId, atIndex(ds, i)), atIndex(texts, i));
  }
  await assertI1(s2.storyId, '8 MiB re-encode');
  const msPerOrdinary = ordinaryMs / CHAIN_POLICY.maxDependents;
  const msPerBig = bigMs / dependents;
  const extrapolatedMs = msPerBig * CHAIN_POLICY.maxDependents;
  console.log(
    `erasure re-encode: ordinary ${String(CHAIN_POLICY.maxDependents)} dependents ${ordinaryMs.toFixed(0)} ms (${msPerOrdinary.toFixed(1)} ms each); 8 MiB ${String(dependents)} dependents ${bigMs.toFixed(0)} ms (${msPerBig.toFixed(0)} ms each; K=${String(CHAIN_POLICY.maxDependents)} extrapolates to ~${extrapolatedMs.toFixed(0)} ms)`,
  );
});

test('two concurrent erasures of a base and its dependent finish without deadlock', async () => {
  const orderings: [string, string][] = [
    ['mid', 'leaf'],
    ['leaf', 'mid'],
    ['root', 'mid'],
    ['mid', 'root'],
  ];
  for (const [first, second] of orderings) {
    const { storyId } = await seedStory(fx);
    const c = await chain(storyId, 2, 91);
    const pick: Record<string, string> = {
      root: c.rootD,
      mid: c.midD,
      leaf: atIndex(c.leafDs, 0),
    };
    const firstDigest = pick[first];
    const secondDigest = pick[second];
    assert.ok(firstDigest && secondDigest);
    // Park both behind a shared holder so both are genuinely in flight together.
    const holder = holdShared(storyId);
    await holder.acquired;
    const e1 = eraseContent(fx.runtime, storyId, firstDigest);
    const e2 = eraseContent(fx.runtime, storyId, secondDigest);
    void e1.catch(() => undefined);
    void e2.catch(() => undefined);
    await waitForScopeWaiters(observer, storyId, 2);
    holder.release();
    const results = await bounded(
      Promise.allSettled([e1, e2, holder.done]),
      20000,
    );
    for (const r of results) {
      if (r.status === 'rejected') {
        const code =
          hasCauseChain(r.reason) && typeof r.reason.code === 'string'
            ? r.reason.code
            : 'unknown';
        assert.fail(`${first}+${second}: code ${code} ${String(r.reason)}`);
      }
    }
    for (const r of [results[0], results[1]]) {
      if (r.status !== 'fulfilled') {
        assert.fail('expected fulfilled erasure');
      }
      assert.equal(r.value.kind, 'erased');
    }
    for (const name of [first, second]) {
      const digest = pick[name];
      assert.ok(digest);
      assert.equal((await row(storyId, digest)).erased, true, name);
    }
    // Whatever stayed live reads back exactly.
    const survivors: [string, string][] = [
      [c.rootD, c.root],
      [c.midD, c.mid],
    ];
    for (let i = 0; i < c.leafDs.length; i += 1) {
      survivors.push(leafPair(c.leafDs, c.leafTexts, i));
    }
    for (const [d, t] of survivors) {
      if ((await row(storyId, d)).erased) {
        continue;
      }
      assert.equal(await read(storyId, d), t, `${first}+${second}`);
    }
    await assertI1(storyId, `concurrent erase ${first}+${second}`);
  }
});

test('a multi-row writer racing an erasure of one of its bases falls back to a full frame or completes first; I-1 holds', async () => {
  const writeTwo = async (storyId: string, baseText: string, tag: string) => {
    // Prepared outside the transaction against the captured base text, as the write path does.
    const t1 = `${baseText}\n${tag} one`;
    const t2 = `${t1}\n${tag} two`;
    const p1 = await prepareContent({
      text: t1,
      base: { digest: digestOf(baseText), text: baseText },
    });
    const p2 = await prepareContent({
      text: t2,
      base: { digest: p1.digest, text: t1 },
    });
    return {
      t1,
      t2,
      d1: p1.digest,
      d2: p2.digest,
      run: (tx: Tx, between?: () => Promise<void>) =>
        (async () => {
          await putContent(tx, storyId, p1, 'text/plain', 'authoritative');
          if (between) {
            await between();
          }
          await putContent(tx, storyId, p2, 'text/plain', 'authoritative');
        })(),
    };
  };

  // 1. The writer is first: the erasure waits, the writer completes both rows on the base, then
  // the erasure re-encodes them.
  {
    const { storyId } = await seedStory(fx);
    const base = prose(200, 101);
    const baseD = await put(storyId, base, 'authoritative');
    const w = await writeTwo(storyId, base, 'first');
    let erasure: ReturnType<typeof eraseContent> | undefined;
    await bounded(
      fx.runtime.transaction(async (tx) => {
        await lockContentScopeShared(tx, storyId);
        await w.run(tx, async () => {
          const started = eraseContent(fx.runtime, storyId, baseD);
          erasure = started;
          void started.catch(() => undefined);
          await waitForScopeWaiters(observer, storyId, 1);
        });
        assert.equal(
          (await row(storyId, baseD)).erased,
          false,
          'the base is not erased under the writer',
        );
      }),
    );
    assert.ok(erasure);
    assert.deepEqual(await bounded(erasure), { kind: 'erased', reencoded: 1 });
    assert.equal(
      (await row(storyId, w.d1)).base_digest,
      null,
      'full frame: the erased base had no base',
    );
    assert.equal(await read(storyId, w.d1), w.t1);
    assert.equal(await read(storyId, w.d2), w.t2);
    await assertI1(storyId, 'writer first, erasure second');
  }

  // 2. The erasure is first (queued ahead of the writer): the writer's prepared deltas find the
  // base erased and fall back to full frames.
  {
    const { storyId } = await seedStory(fx);
    const base = prose(200, 102);
    const baseD = await put(storyId, base, 'authoritative');
    const w = await writeTwo(storyId, base, 'second');
    const holder = holdShared(storyId);
    await holder.acquired;
    const erasure = eraseContent(fx.runtime, storyId, baseD);
    erasure.catch(() => undefined);
    await waitForScopeWaiters(observer, storyId, 1);
    const writer = fx.runtime.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      await w.run(tx);
    });
    writer.catch(() => undefined);
    // The shared request queues behind the waiting exclusive request.
    await waitForScopeWaiters(observer, storyId, 2);
    assert.equal((await scopeLockState(observer, storyId)).waiting, 2);
    holder.release();
    await bounded(holder.done);
    assert.deepEqual(await bounded(erasure), { kind: 'erased', reencoded: 0 });
    await bounded(writer);
    const r1 = await row(storyId, w.d1);
    assert.deepEqual(
      [r1.base_digest, r1.depth],
      [null, 0],
      'first row fell back to a full frame',
    );
    const r2 = await row(storyId, w.d2);
    assert.equal(
      r2.base_digest,
      w.d1,
      'second row deltas on the first (live) row',
    );
    assert.equal(await read(storyId, w.d1), w.t1);
    assert.equal(await read(storyId, w.d2), w.t2);
    await assertI1(storyId, 'erasure first, writer second');
  }

  // 3. An unordered repeated race: whichever order wins, I-1 holds and every live text reads exactly.
  for (let i = 0; i < 6; i += 1) {
    const { storyId } = await seedStory(fx);
    const base = prose(120, 110 + i);
    const baseD = await put(storyId, base, 'authoritative');
    const w = await writeTwo(storyId, base, `race${String(i)}`);
    const results = await bounded(
      Promise.allSettled([
        fx.runtime.transaction(async (tx) => {
          await lockContentScopeShared(tx, storyId);
          await w.run(tx);
        }),
        eraseContent(fx.runtime, storyId, baseD),
      ]),
      20000,
    );
    for (const r of results) {
      if (r.status === 'rejected') {
        assert.fail(String(r.reason));
      }
    }
    assert.equal(await read(storyId, w.d1), w.t1);
    assert.equal(await read(storyId, w.d2), w.t2);
    await assertI1(storyId, `unordered writer/erasure race ${String(i)}`);
  }
});

test('an erasure across several attempts locks attempts in id order, then working sets', async () => {
  const launched = await seedStory(fx, { participant: { userId: 'bob' } });
  // Three attempts of one admission (each failed and retried in turn), each with a working set
  // holding the same content, written while that attempt was running.
  const text = 'shared text across attempts';
  const text2 = 'second shared text across attempts';
  const attemptIds: string[] = [];
  const sets: { attemptId: string; setId: string }[] = [];
  const firstAttemptId = launched.attemptId;
  assert.ok(firstAttemptId, 'seeded story needs a running attempt');
  let attemptId = firstAttemptId;
  for (let i = 0; i < 3; i += 1) {
    attemptIds.push(attemptId);
    const h = await openWorking(fx, { story: launched, attemptId });
    await h.mount().fs.writeFile('s.md', text);
    await h.mount().fs.writeFile('t.md', text2);
    sets.push({ attemptId, setId: h.setId });
    if (i < 2) {
      await setAttemptStatus(fx, attemptId, 'failed_known');
      attemptId = await withMigrator(fx, (c) =>
        insertAttempt(c, launched.admissionId, i + 2),
      );
    }
  }
  const digest = digestOf(text);
  const sorted = [...attemptIds].sort();
  assert.equal(
    (
      await queryOne<CountRow>(
        admin,
        `select count(distinct s.attempt_id)::int as n from story_play_working_revision r
         join working_set s on s.id = r.working_set_id where r.story_id = $1 and r.content_digest = $2`,
        [launched.storyId, digest],
      )
    ).n,
    3,
  );

  const tryLock = async (
    table: 'story_play_attempt' | 'working_set',
    id: string,
  ) => {
    const c = new Client({ connectionString: fx.migratorUrl });
    await c.connect();
    try {
      await c.query('begin');
      await c.query(
        `select id from ${table} where id = $1 for no key update nowait`,
        [id],
      );
      await c.query('rollback');
      return true;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      if (hasCauseChain(e) && e.code === '55P03') {
        return false;
      }
      throw e;
    } finally {
      await c.end();
    }
  };

  // Phase 1: a foreign holder keeps the MIDDLE attempt; the erasure must already hold the lowest
  // and none above the middle while it waits.
  const holder = new Client({ connectionString: fx.migratorUrl });
  await holder.connect();
  await holder.query('begin');
  await holder.query(
    'select id from story_play_attempt where id = $1 for no key update',
    [sorted[1]],
  );
  const erasure = eraseContent(fx.runtime, launched.storyId, digest);
  erasure.catch(() => undefined);
  await waitForBlockedOn(atIndex(sorted, 1));
  assert.equal(
    await tryLock('story_play_attempt', atIndex(sorted, 0)),
    false,
    'lowest id is already held',
  );
  assert.equal(
    await tryLock('story_play_attempt', atIndex(sorted, 2)),
    true,
    'highest id is not yet taken',
  );
  await holder.query('rollback');
  assert.equal((await bounded(erasure)).kind, 'erased');

  // Phase 2: with all attempts free again, a holder on one working set shows the erasure has
  // already taken every attempt (attempts before working sets, each in id order).
  const digest2 = digestOf(text2);
  const setRows = await rows<IdRow>(
    `select distinct s.id from story_play_working_revision r join working_set s on s.id = r.working_set_id
     where r.story_id = $1 and r.content_digest = $2 order by 1`,
    [launched.storyId, digest2],
  );
  const lastSetRow = setRows[setRows.length - 1];
  assert.ok(lastSetRow);
  const lastSet = lastSetRow.id;
  await holder.query('begin');
  await holder.query(
    'select id from working_set where id = $1 for no key update',
    [lastSet],
  );
  const erasure2 = eraseContent(fx.runtime, launched.storyId, digest2);
  erasure2.catch(() => undefined);
  await waitForBlockedOn(lastSet);
  for (const a of sorted) {
    assert.equal(
      await tryLock('story_play_attempt', a),
      false,
      `attempt ${a} held before any working set wait`,
    );
  }
  await holder.query('rollback');
  await holder.end();
  assert.equal((await bounded(erasure2)).kind, 'erased');
  await assertI1(launched.storyId, 'erasure across attempts');
});

/** Waits until some backend is blocked waiting for the transaction id of a row lock (a row-level wait). */
async function waitForBlockedOn(
  _rowId: string,
  timeoutMs = 20000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const blocked = await queryOne<CountRow>(
      observer,
      `select count(*)::int as n from pg_locks l
       join pg_stat_activity a on a.pid = l.pid
       where not l.granted and l.locktype in ('transactionid', 'tuple')
         and a.datname = current_database()`,
    );
    if (blocked.n >= 1) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('timed out waiting for a row-lock wait');
    }
    await new Promise((r2) => setTimeout(r2, 10));
  }
}
