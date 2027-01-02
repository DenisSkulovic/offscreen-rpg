// The erasure of closed accounts over real PostgreSQL, with the races on separate connections.
// No operation of the package closes an account yet, so each case inserts the row.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'vitest';
import { z } from 'zod';
import { AccountClosureRepository } from '../../src/closure/account-closure.repository.js';
import { AccountClosureService } from '../../src/closure/account-closure.service.js';
import { AccountErasureService } from '../../src/closure/account-erasure.service.js';
import {
  createAccountClosures,
  createAccountErasure,
} from '../../src/index.js';
import type { Client, Instance } from './fixture.js';
import {
  client,
  count,
  instance,
  rowsOf,
  runtimeStore,
  sql,
  testStore,
  useNativeStore,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});
beforeEach(async () => {
  await sql('DELETE FROM "user"');
});

const PAST = '30 days 1 minute';

async function account(id: string) {
  await sql(
    `INSERT INTO "user" (id, name, email, image, updated_at) VALUES ('${id}', 'Name ${id}', '${id}@example.test', 'https://picture.test/${id}', now())`,
  );
  await sql(
    `INSERT INTO session (id, token, user_id, expires_at, updated_at) VALUES ('${id}-session', '${id}-token', '${id}', now() + interval '1 day', now())`,
  );
  await sql(
    `INSERT INTO account (id, account_id, provider_id, user_id, updated_at) VALUES ('${id}-github', '${id}', 'github', '${id}', now())`,
  );
}

async function closed(id: string, ago: string) {
  await account(id);
  await sql(
    `INSERT INTO account_closure (user_id, closed_at) VALUES ('${id}', now() - interval '${ago}')`,
  );
}

/** What is left of the account: user, sessions, GitHub link, closure. */
async function kept(id: string) {
  return [
    await count(`SELECT count(*) n FROM "user" WHERE id = '${id}'`),
    await count(`SELECT count(*) n FROM session WHERE user_id = '${id}'`),
    await count(`SELECT count(*) n FROM account WHERE user_id = '${id}'`),
    await count(
      `SELECT count(*) n FROM account_closure WHERE user_id = '${id}'`,
    ),
  ];
}

async function marks(id: string) {
  const [row] = await rowsOf(
    `SELECT erasure_started_at::text started, erasure_tried_at::text tried FROM account_closure WHERE user_id = '${id}'`,
    z.object({ started: z.string().nullable(), tried: z.string().nullable() }),
  );
  return row;
}

async function triedAgo(id: string, ago: string) {
  await sql(
    `UPDATE account_closure SET erasure_tried_at = now() - interval '${ago}' WHERE user_id = '${id}'`,
  );
}

/** The operations as another process has them, each over its own connections. */
function operations() {
  const { db } = runtimeStore();
  return {
    erasure: createAccountErasure(db),
    closures: createAccountClosures(db),
  };
}

/** The erasure inside a transaction that the case holds open. */
function within(tx: ConstructorParameters<typeof AccountClosureRepository>[0]) {
  return new AccountErasureService(new AccountClosureRepository(tx));
}

test('AN-123 an account is handed out only after 30 times 24 hours, and marked', async () => {
  const { erasure } = operations();
  await closed('young', '29 days 23 hours 59 minutes');
  await account('open');

  assert.equal(await erasure.claimDue(), undefined);
  assert.deepEqual(await marks('young'), { started: null, tried: null });

  await closed('due', PAST);
  assert.equal(await erasure.claimDue(), 'due');
  const first = await marks('due');
  assert.notEqual(first?.started, null);
  assert.notEqual(first?.tried, null);
  assert.deepEqual(await marks('young'), { started: null, tried: null });
});

test('AN-124 an account is handed out again only after 30 minutes, and its first mark stays', async () => {
  const { erasure } = operations();
  await closed('due', PAST);
  assert.equal(await erasure.claimDue(), 'due');
  const first = await marks('due');

  await triedAgo('due', '29 minutes');
  assert.equal(await erasure.claimDue(), undefined);
  await triedAgo('due', '31 minutes');
  assert.equal(await erasure.claimDue(), 'due');

  assert.equal((await marks('due'))?.started, first?.started);
});

test('AN-127 those never handed out come first, then the longest ago, then the first closed', async () => {
  const { erasure } = operations();
  await closed('tried-lately', '40 days');
  await triedAgo('tried-lately', '1 hour');
  await closed('tried-long-ago', '31 days');
  await triedAgo('tried-long-ago', '2 hours');
  await closed('newer', '32 days');
  await closed('older', '33 days');

  const order = [];
  for (let n = 0; n < 5; n += 1) {
    order.push(await erasure.claimDue());
  }

  assert.deepEqual(order, [
    'older',
    'newer',
    'tried-long-ago',
    'tried-lately',
    undefined,
  ]);
});

test('AN-124 a claim that meets an unfinished one takes another account, or none', async () => {
  const { erasure } = operations();
  await closed('older', '33 days');
  await closed('newer', '32 days');
  const { db } = runtimeStore();

  await db.transaction(async (tx) => {
    assert.equal(await within(tx).claimDue(), 'older');
    assert.equal(await erasure.claimDue(), 'newer');
    assert.equal(await erasure.claimDue(), undefined);
  });
});

/** A promise that the case settles itself. */
function latch() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** A restore whose transaction has begun, and which asks for the account only once the case says so. */
async function begunRestore(userId: string, sessionId: string) {
  const { db } = runtimeStore();
  const begun = latch();
  const gate = latch();
  let inTime: unknown;
  const closures = new AccountClosureService(new AccountClosureRepository(db), {
    transaction: (work) =>
      db.transaction(async (tx) => {
        const { rows } = await tx.execute(
          `SELECT now() <= closed_at + interval '720 hours' AS in_time FROM account_closure WHERE user_id = '${userId}'`,
        );
        inTime = rows[0]?.in_time;
        begun.open();
        await gate.opened;
        return await work(tx);
      }),
  });
  const answer = closures.restore(userId, sessionId);
  await begun.opened;
  return { answer, inTime, go: gate.open };
}

test('AN-122 a restore that began in time and gets the account after the claim is refused', async () => {
  await closed('late', '29 days 23 hours 59 minutes 57 seconds');
  const restore = await begunRestore('late', 'late-session');
  assert.equal(restore.inTime, true);
  await sql('SELECT pg_sleep(3.5)');
  const { db } = runtimeStore();

  // The claim holds the row, uncommitted, when the restore asks for it.
  await db
    .transaction(async (tx) => {
      assert.equal(await within(tx).claimDue(), 'late');
      restore.go();
      await testStore().waitUntilBlocked(1);
    })
    // Also where the case fails, so that no transaction stays open.
    .finally(restore.go);

  assert.equal(await restore.answer, 'expired');
  assert.deepEqual(await kept('late'), [1, 1, 1, 1]);
  assert.notEqual((await marks('late'))?.started, null);
});

test('AN-121 AN-124 a restore that holds the account first keeps it, and the claim passes it over', async () => {
  const { closures, erasure } = operations();
  await closed('back', '29 days 23 hours 59 minutes 57 seconds');
  await sql(
    `INSERT INTO session (id, token, user_id, expires_at, updated_at) VALUES ('other', 'other', 'back', now() + interval '1 day', now())`,
  );
  const holder = runtimeStore().db;

  // The held session stops the restore after it took the closure and before it commits.
  const restoring = await holder.transaction(async (tx) => {
    await tx.execute(`SELECT 1 FROM session WHERE id = 'other' FOR UPDATE`);
    const started = closures.restore('back', 'back-session');
    await testStore().waitUntilBlocked(1);
    await sql('SELECT pg_sleep(3.5)');
    assert.equal(await erasure.claimDue(), undefined);
    return { started };
  });

  assert.equal(await restoring.started, 'restored');
  assert.equal(await erasure.claimDue(), undefined);
  assert.deepEqual(await kept('back'), [1, 1, 1, 0]);
});

test('AN-121 an account restored on its last day is not handed out', async () => {
  const { closures, erasure } = operations();
  await closed('back', '29 days 23 hours 59 minutes');

  assert.equal(await closures.restore('back', 'back-session'), 'restored');

  assert.equal(await erasure.claimDue(), undefined);
});

test('AN-122 a restore that meets the forgetting of the details is refused', async () => {
  const { closures, erasure } = operations();
  await closed('gone', PAST);
  await erasure.claimDue();
  const { db } = runtimeStore();

  const restoring = await db.transaction(async (tx) => {
    assert.equal(await within(tx).forget('gone'), 'forgotten');
    const started = closures.restore('gone', 'gone-session');
    await testStore().waitUntilBlocked(1);
    return { started };
  });

  assert.equal(await restoring.started, 'expired');
});

test('AN-98 AN-125 forgetting removes the user, sessions, GitHub link and closure of that account only', async () => {
  const { erasure } = operations();
  await closed('due', PAST);
  await closed('other', PAST);
  await sql(
    `UPDATE account_closure SET closed_at = now() - interval '29 days' WHERE user_id = 'other'`,
  );
  assert.equal(await erasure.claimDue(), 'due');

  assert.equal(await erasure.forget('due'), 'forgotten');
  assert.equal(await erasure.forget('due'), 'forgotten');

  assert.deepEqual(await kept('due'), [0, 0, 0, 0]);
  assert.deepEqual(await kept('other'), [1, 1, 1, 1]);
});

test('AN-125 an open account and a restorable one are refused and keep everything', async () => {
  const { erasure } = operations();
  await account('open');
  await closed('restorable', '29 days');

  assert.equal(await erasure.forget('open'), 'refused');
  assert.equal(await erasure.forget('restorable'), 'refused');

  assert.deepEqual(await kept('open'), [1, 1, 1, 0]);
  assert.deepEqual(await kept('restorable'), [1, 1, 1, 1]);
});

test('AN-102 whoever signs in again after the details are gone is a new user', async () => {
  const { erasure } = operations();
  const identity = { id: 801, email: 'c801@example.test' };
  const userId = async () =>
    (
      await rowsOf(
        `SELECT user_id id FROM account WHERE account_id = '801'`,
        z.object({ id: z.string() }),
      )
    )[0]?.id ?? '';
  await github.signIn(identity);
  const before = await userId();
  await sql(
    `INSERT INTO account_closure (user_id, closed_at) VALUES ('${before}', now() - interval '${PAST}')`,
  );
  assert.equal(await erasure.claimDue(), before);
  assert.equal(await erasure.forget(before), 'forgotten');

  const { jar } = await github.signIn(identity);

  const read = await auth.sessions.resolveSession(
    new Headers({ cookie: jar.header() }),
  );
  assert.ok(read.kind === 'authenticated');
  assert.notEqual(read.user.id, before);
  assert.equal(await userId(), read.user.id);
});

test('AN-126 the overdue are counted from a day past the 30 days, with the oldest age', async () => {
  const { erasure } = operations();
  await closed('due', '30 days 23 hours 59 minutes');
  assert.deepEqual(await erasure.readOverdue(), {
    count: 0,
    oldestAgeSeconds: 0,
  });

  await closed('late', '31 days 1 minute');
  await closed('later', '40 days');
  const overdue = await erasure.readOverdue();

  assert.equal(overdue.count, 2);
  const days40 = 40 * 24 * 60 * 60;
  assert.ok(overdue.oldestAgeSeconds >= days40);
  assert.ok(overdue.oldestAgeSeconds < days40 + 60);
});
