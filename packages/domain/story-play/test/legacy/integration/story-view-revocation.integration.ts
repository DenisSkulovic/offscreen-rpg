// Owner decision 2026-12-07: the bounded player StoryView keeps its lock-free REPEATABLE READ
// membership check; an already authorized in-flight read may answer from its snapshot.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. The interleaving is ordered
// by a table lock and pg_stat_activity observation, never by sleeps.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AuthorityDenied, removeMember } from '@offscreen/stories';
import { readStoryView } from '../../../src/legacy/reads/story-view.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { publishedChain } from '../../fixtures/publish.js';
import {
  addMember,
  alice,
  bob,
  bounded,
  holdTableLock,
  queryRows,
  waitForBlocked,
  withMigrator,
  withSuperuser,
} from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx.cleanup();
});

const denialOf = async (storyId: string) => {
  const error: unknown = await bounded(
    readStoryView(fx.runtime, bob, { storyId }),
  ).then(
    () => assert.fail('the read was not denied'),
    (e: unknown) => e,
  );
  assert.ok(error instanceof AuthorityDenied, String(error));
  return {
    name: error.name,
    message: error.message,
    own: { name: error.name, message: error.message },
  };
};

const revocations: [string, (storyId: string) => Promise<void>][] = [
  [
    'member removal',
    async (storyId) => {
      const r = await removeMember(fx.runtime, alice, {
        storyId,
        userId: bob.userId,
      });
      assert.equal(r.kind, 'removed');
    },
  ],
  [
    'can_read withdrawal',
    async (storyId) => {
      await withMigrator(fx, async (c) => {
        const r = await c.query(
          'update story_member set can_read = false, can_play = false where story_id = $1 and user_id = $2',
          [storyId, bob.userId],
        );
        assert.equal(r.rowCount, 1);
      });
    },
  ],
];

for (const [name, revoke] of revocations) {
  test(`StoryView and a concurrent ${name}: the in-flight read answers from its snapshot, later reads are concealed`, async () => {
    const { storyId } = await publishedChain(fx);
    await addMember(fx, storyId, bob.userId);
    const baseline = await readStoryView(fx.runtime, bob, { storyId });
    assert.ok(baseline.publication, 'the view serves a passage body');

    // The head read waits on this lock, after the membership check has fixed the snapshot.
    const hold = await holdTableLock(fx, 'story_publication');
    let settled = false;
    let inFlight;
    try {
      inFlight = readStoryView(fx.runtime, bob, { storyId }).finally(() => {
        settled = true;
      });
      inFlight.catch(() => undefined);
      await waitForBlocked(fx, 1);
      const waits = await withSuperuser(fx, (observer) =>
        queryRows<{ relation: string }>(
          observer,
          `select l.relation::regclass::text as relation
             from pg_locks l join pg_stat_activity a on a.pid = l.pid
             where not l.granted and a.usename = 'game_runtime'`,
        ),
      );
      assert.deepEqual(waits, [{ relation: 'story_publication' }]);

      // The revocation commits while the view is in flight: no row lock holds it back.
      await bounded(revoke(storyId), 5000);
      assert.equal(settled, false);

      // A request starting now is denied while the older one is still waiting.
      await denialOf(storyId);
      assert.equal(settled, false);
    } finally {
      await hold.release();
    }

    assert.deepEqual(await bounded(inFlight), baseline);
    assert.deepEqual(await denialOf(storyId), await denialOf(randomUUID()));
  });
}
