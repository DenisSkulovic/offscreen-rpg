// WVW-07 group acceptance: effect-record ordinals under concurrent research-style writers, and
// FND-Q5 (in-process part): two runtimes with separate pools and trackers on one attempt.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { StaleFileError } from '@mastra/core/workspace';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import { recordEffect } from '../../../src/legacy/writing/tool-effects/records.js';
import { ReadObservationTracker } from '../../../src/legacy/writing/tools/read-observations.js';
import { effectiveDocuments } from '../../../src/legacy/workspace/views.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  bounded,
  directMount,
  effectRows,
  identityOf,
  key,
  openWorking,
  queryOne,
  sha256,
  withMigrator,
} from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx.cleanup();
});

test('effect ordinals are contiguous, unique and in commit order under concurrent research-style writers', async () => {
  const h = await openWorking(fx, { base: { 'lore/a.md': 'base' } });
  const fence = createFence(identityOf(h));
  const writerCount = 6;
  const effectsPerWriter = 5;
  const commits: { effectKey: string; at: bigint }[] = [];
  const writer = async (w: number) => {
    for (let i = 0; i < effectsPerWriter; i++) {
      const effectKey = `research-${String(w)}-${String(i)}-${key()}`;
      await fx.runtime.transaction(async (tx) => {
        const grant = await fence(tx);
        await recordEffect(tx, {
          attemptId: grant.attemptId,
          invocation: {
            effectKey,
            intentSha256: sha256(effectKey),
            toolName: 'research',
            toolVersion: '1',
            observe: () => undefined,
          },
          status: 'ok',
        });
      });
      commits.push({ effectKey, at: process.hrtime.bigint() });
    }
  };
  // Mixed with provider writes and reads on the same attempt (own pool connections).
  const providerOps = (async () => {
    for (let i = 0; i < 4; i++) {
      await h
        .mount()
        .fs.writeFile(`notes/n${String(i)}.md`, `note ${String(i)}`);
      await h.mount().fs.readFile('lore/a.md');
    }
  })();
  await bounded(
    Promise.all([
      ...Array.from({ length: writerCount }, (_, w) => writer(w)),
      providerOps,
    ]),
  );
  const rows = await effectRows(fx, h.attemptId);
  const expected = writerCount * effectsPerWriter + 8;
  assert.equal(rows.length, expected);
  assert.deepEqual(
    rows.map((r) => r.ordinal),
    Array.from({ length: expected }, (_, i) => i + 1),
    'contiguous from 1, no gap, no duplicate',
  );
  assert.equal(new Set(rows.map((r) => r.effect_key)).size, expected);
  // Commit order: the ordinal is allocated under the attempt row lock, held to commit, so the
  // order in which commits returned equals the ordinal order for every research writer.
  const ordinalOf = new Map(rows.map((r) => [r.effect_key, r.ordinal]));
  const ordinalFor = (effectKey: string) => {
    const ordinal = ordinalOf.get(effectKey);
    if (ordinal === undefined) {
      assert.fail(`missing ordinal for ${effectKey}`);
    }
    return ordinal;
  };
  const byCommit = commits.map((c) => ordinalFor(c.effectKey));
  const perWriter = new Map<string, number[]>();
  for (const c of commits) {
    const writerKey = c.effectKey.split('-')[1];
    if (writerKey === undefined) {
      assert.fail(`bad effect key ${c.effectKey}`);
    }
    perWriter.set(writerKey, [
      ...(perWriter.get(writerKey) ?? []),
      ordinalFor(c.effectKey),
    ]);
  }
  for (const list of perWriter.values()) {
    assert.deepEqual(
      list,
      [...list].sort((a, b) => a - b),
      'one writer commits in ordinal order',
    );
  }
  const sortedByCommit = [...commits]
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((c) => ordinalFor(c.effectKey));
  // A commit's return is observed after its ordinal was allocated, so the next ordinal is never
  // returned strictly before an earlier one by more than the writer interleaving: check monotonic runs.
  assert.equal(byCommit.length, writerCount * effectsPerWriter);
  const prevOrdinal = (index: number, ordinals: number[]) => {
    const value = ordinals[index - 1];
    if (value === undefined) {
      assert.fail('missing previous ordinal');
    }
    return value;
  };
  assert.equal(
    sortedByCommit.filter((o, i, a) => i > 0 && o < prevOrdinal(i, a)).length <=
      writerCount - 1,
    true,
    'commit-return order follows ordinal order (JS resume order may swap only concurrent returns)',
  );
});

test('FND-Q5 (in-process): two runtimes with separate pools and trackers refuse a stale edit across runtimes', async () => {
  const h = await openWorking(fx);
  const second: Database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: fx.runtimeUrl, DB_POOL_MAX: '4' }),
    () => undefined,
  );
  try {
    const runtime = (db: Database['db']) => {
      const view = (path: string) =>
        db.transaction(async (tx) => {
          const [doc] = await effectiveDocuments(tx, h.setId, 'candidate', {
            path,
          });
          return doc === undefined
            ? undefined
            : {
                scope: 'working:candidate',
                documentId: doc.documentId,
                revision: doc.revision,
              };
        });
      const tracker = new ReadObservationTracker({ resolve: view });
      const mount = () => {
        const m = directMount(h, { db });
        return { ...m, fs: m.fs, tracker, observe: m.invocation.observe };
      };
      return { db, tracker, mount };
    };
    const primaryRuntime = runtime(fx.runtime);
    const secondaryRuntime = runtime(second.db);
    await primaryRuntime.mount().fs.writeFile('doc.md', 'v1');

    const read = async (r: typeof primaryRuntime) => {
      const m = directMount(h, {
        db: r.db,
        disclose: (d) => {
          r.tracker.record(d.observation);
        },
      });
      const text = await m.fs.readFile('doc.md');
      const stat = await m.fs.stat('doc.md');
      return { text, token: stat.modifiedAt };
    };
    const a1 = await read(primaryRuntime);
    const b1 = await read(secondaryRuntime);
    assert.equal(a1.text, 'v1');
    assert.equal(b1.text, 'v1', 'read-your-writes across pools');
    assert.deepEqual(a1.token, b1.token);
    assert.equal(
      (await primaryRuntime.tracker.needsReRead('doc.md', a1.token))
        .needsReRead,
      false,
    );
    assert.equal(
      (await secondaryRuntime.tracker.needsReRead('doc.md', b1.token))
        .needsReRead,
      false,
    );

    // Runtime B edits; runtime A's tracker and token are now stale.
    await directMount(h, { db: second.db }).fs.writeFile(
      'doc.md',
      'v2 from B',
      { expectedMtime: b1.token },
    );
    assert.equal(
      (await primaryRuntime.tracker.needsReRead('doc.md', a1.token))
        .needsReRead,
      true,
    );
    assert.equal(
      (await secondaryRuntime.tracker.needsReRead('doc.md', b1.token))
        .needsReRead,
      true,
      'B advanced its own revision, and records only what it read',
    );
    await assert.rejects(
      directMount(h, { db: fx.runtime }).fs.writeFile('doc.md', 'v2 from A', {
        expectedMtime: a1.token,
      }),
      StaleFileError,
    );
    assert.equal(
      await directMount(h, { db: fx.runtime }).fs.readFile('doc.md'),
      'v2 from B',
    );

    // A re-reads and edits; now B is stale.
    const a2 = await read(primaryRuntime);
    await directMount(h, { db: fx.runtime }).fs.writeFile(
      'doc.md',
      'v3 from A',
      { expectedMtime: a2.token },
    );
    await assert.rejects(
      directMount(h, { db: second.db }).fs.writeFile('doc.md', 'v3 from B', {
        expectedMtime: a2.token,
      }),
      StaleFileError,
    );

    // Same token, two runtimes at once: exactly one wins.
    const t = (await directMount(h, { db: fx.runtime }).fs.stat('doc.md'))
      .modifiedAt;
    const results = await bounded(
      Promise.allSettled([
        directMount(h, { db: fx.runtime }).fs.writeFile('doc.md', 'race A', {
          expectedMtime: t,
        }),
        directMount(h, { db: second.db }).fs.writeFile('doc.md', 'race B', {
          expectedMtime: t,
        }),
      ]),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const lost = results.find(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    if (lost === undefined) {
      assert.fail('expected a rejected race');
    }
    assert.ok(lost.reason instanceof StaleFileError);

    const { n } = await withMigrator(fx, (c) =>
      queryOne<{ n: number }>(
        c,
        `select count(*)::int as n from story_play_working_revision where working_set_id = $1`,
        [h.setId],
      ),
    );
    assert.equal(
      n,
      4,
      'v1, v2, v3 and the race winner; every refused write appended nothing',
    );
    const ordinals = (await effectRows(fx, h.attemptId)).map((r) => r.ordinal);
    assert.deepEqual(
      ordinals,
      ordinals.map((_, i) => i + 1),
      'one contiguous effect sequence across both runtimes',
    );
  } finally {
    await second.close();
  }
});
