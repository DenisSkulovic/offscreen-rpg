// W6-06 G02: launch and replay, quote, finance, conclusive absence and prepared launch.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { StarterRelease } from '@offscreen/content-packages';
import { decodeChain, digestOf, type Frame } from '@offscreen/text-versioning';
import { financeTransaction } from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { STORY_COMMAND_LOCK_CLASS } from '../../src/commands/receipts.js';
import { launchStory, type LaunchDeps } from '../../src/commands/launch.js';
import { quoteLaunch } from '../../src/commands/quotes.js';
import { readLaunchStatus } from '../../src/commands/status.js';
import { eraseContent } from '../../src/content/erase.js';
import {
  signQuote,
  type QuotePayload,
} from '../../src/commands/quote-token.js';
import { readSyntheticFunding } from '../../src/execution/synthetic-funding.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import { PublicationRefusal } from '../../src/publication/prepare.js';
import { bounded } from '../fixtures/rows.js';
import { altered, bellText, delistedRelease } from '../fixtures/starter.js';
import {
  createHarness,
  KEY_1,
  KEY_2,
  KEYS,
  POLICY,
  ROUTE,
  SCRIPTED_DEV_AUTHORITY,
  SCRIPTED_DEV_RUNTIME,
  type Harness,
  type Player,
  type Quoted,
} from './launch-admission.harness.js';

let h: Harness;
before(async () => {
  h = await createHarness();
});
beforeEach(() => {
  h.errors.length = 0;
});
after(async () => {
  await h?.close();
});

const refused = (code: string) => ({ status: 'refused', code });

/** No table that a launch may write has changed. */
async function writesNothing<T>(run: () => Promise<T>): Promise<T> {
  const before = await h.counts();
  const result = await run();
  assert.deepEqual(await h.counts(), before);
  return result;
}

async function added<T>(
  run: () => Promise<T>,
): Promise<{ result: T; delta: Record<string, number> }> {
  const before = await h.counts();
  const result = await run();
  const now = await h.counts();
  const delta = Object.fromEntries(
    Object.entries(now)
      .map(([table, n]) => [table, n - before[table]!] as const)
      .filter(([, n]) => n !== 0),
  );
  return { result, delta };
}

const payloadOf = (token: string): QuotePayload =>
  JSON.parse(
    Buffer.from(token.split('.')[0]!, 'base64url').toString('latin1'),
  ) as QuotePayload;

const status = (who: Player, q: Quoted, token?: string, over = {}) =>
  readLaunchStatus(h.db, h.deps(over), who.actor, q.launchId, token);

const dialect = new PgDialect();

/**
 * The composition database with one statement of every transaction intercepted: `skip`
 * does not run it, and `meet` holds two transactions there until both arrive.
 */
function intercepted(options: {
  skip: (text: string, params: unknown[]) => boolean;
  meet: (text: string) => boolean;
}): Db {
  let arrived = 0;
  let release!: () => void;
  const both = new Promise<void>((resolve) => (release = resolve));
  const wrap = (tx: Tx): Tx =>
    new Proxy(tx, {
      get(target, property) {
        if (property === 'execute') {
          return async (query: ReturnType<typeof sql>) => {
            const { sql: text, params } = dialect.sqlToQuery(query);
            if (options.skip(text, params)) {
              return { rows: [] };
            }
            if (options.meet(text)) {
              if (++arrived === 2) {
                release();
              }
              await bounded(both, 10_000);
            }
            return target.execute(query);
          };
        }
        const value = Reflect.get(target, property, target) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  return {
    transaction: (body: (tx: Tx) => Promise<unknown>, config: never) =>
      h.db.transaction((tx) => body(wrap(tx)), config),
  } as unknown as Db;
}

test('the cases run as the composition role', async () => {
  const { rows } = await h.db.execute(sql`select current_user as "user"`);
  assert.deepEqual(rows, [{ user: 'usage_composition_runtime' }]);
});

// Launch and replay.

test('two identical concurrent launches create one of everything and agree', async () => {
  const p = await h.player();
  for (let round = 0; round < 5; round += 1) {
    const q = await h.quote(p);
    const { result, delta } = await added(() =>
      Promise.all([h.launch(p, q), h.launch(p, q)]),
    );
    assert.deepEqual(
      result.map((r) => r.status).sort(),
      ['admitted', 'replayed'],
      JSON.stringify([result, h.errors]),
    );
    const [a, b] = result as {
      launchId: string;
      storyId: string;
      attemptId: string;
    }[];
    assert.deepEqual(
      [a!.launchId, a!.storyId, a!.attemptId],
      [b!.launchId, b!.storyId, b!.attemptId],
    );
    assert.equal(delta['story'], 1);
    assert.equal(delta['story_play_admission'], 1);
    assert.equal(delta['story_play_attempt'], 1);
    assert.equal(delta['story_play_command'], 1);
    assert.equal(delta['usage_operation'], 1);
    assert.equal(delta['usage_attempt'], undefined);
    const [attempt] = await h.rows(
      `select t.start_state, t.status, o.task_id = t.id::text as task,
            o.id = t.usage_operation_id as linked, length(a.composition_digest) as digest
       from story_play_attempt t
       join story_play_admission a on a.id = t.admission_id
       join usage_operation o on o.id = t.usage_operation_id
      where a.story_id = $1`,
      [a!.storyId],
    );
    assert.deepEqual(attempt, {
      start_state: 'pending',
      status: 'running',
      task: true,
      linked: true,
      digest: 64,
    });
  }
});

test('without the command-key lock Stories serializes and the loser replays', async () => {
  // A prepared launch: a generated one is already serialized by the finance lock.
  const p = await h.player();
  const q = await h.quotePrepared(p);
  const db = intercepted({
    skip: (text, params) =>
      text.includes('pg_advisory_xact_lock') &&
      params.includes(STORY_COMMAND_LOCK_CLASS),
    // The quote expiry check: both have already found no receipt.
    meet: (text) => text.includes('clock_timestamp() <'),
  });
  const send = () =>
    launchStory(db, h.deps(), p.actor, {
      launchId: q.launchId,
      selection: q.selection,
      quoteToken: q.quoteToken,
    });
  const { result, delta } = await added(() => Promise.all([send(), send()]));
  assert.deepEqual(result.map((r) => r.status).sort(), [
    'admitted',
    'replayed',
  ]);
  assert.equal(delta['story'], 1);
  assert.equal(delta['story_play_admission'], 1);
  assert.equal(delta['story_play_command'], 1);
  assert.equal(delta['story_publication'], 1);
});

test('the same key with another intent, policy or consent is another command', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  assert.equal((await h.launch(p, q)).status, 'admitted');
  const conflict = refused('operation_conflict');
  const permitted = { holdPermitted: async () => true };
  const selection = { ...q.selection, premise: 'Another premise.' };
  const consent = signQuote(KEYS, {
    ...payloadOf(q.quoteToken),
    phaseCaps: { initialization: '11', opening: '20' },
  });
  for (const request of [
    { selection },
    { openingPolicy: 'hold' },
    { quoteToken: consent },
  ]) {
    assert.deepEqual(
      await writesNothing(() => h.launch(p, q, permitted, request)),
      conflict,
      JSON.stringify(Object.keys(request)),
    );
  }
  // The identical command still replays the first receipt.
  assert.equal(
    (await writesNothing(() => h.launch(p, q, permitted))).status,
    'replayed',
  );
});

test('erasing a command premise digest leaves the command receipt replay equal', async () => {
  const p = await h.player();
  const q = await h.quote(p, {
    premise: 'A harbour town where the tide keeps its own calendar.',
  });
  const first = await h.launch(p, q);
  assert.ok(first.status === 'admitted', JSON.stringify([first, h.errors]));
  const bodies = await h.rows<{ digest: string }>(
    'select digest from story_play_content where story_id = $1',
    [first.storyId],
  );
  assert.ok(bodies.length >= 1, 'the premise is stored as content');
  const receipt = () =>
    h.rows(
      'select intent, intent_digest from story_play_command where story_id = $1',
      [first.storyId],
    );
  const receiptBefore = await receipt();
  for (const body of bodies) {
    await eraseContent(h.fx.runtime, first.storyId, body.digest);
  }
  const [gone] = await h.rows<{ n: number }>(
    'select count(*)::int as n from story_play_content where story_id = $1 and erased_at is not null',
    [first.storyId],
  );
  assert.equal(gone!.n, bodies.length);

  assert.deepEqual(await writesNothing(() => h.launch(p, q)), {
    ...first,
    status: 'replayed',
  });
  assert.deepEqual(await receipt(), receiptBefore);
});

test('a premise with NUL and a non-BMP character round-trips through content', async () => {
  const p = await h.player();
  const premise = 'Under\u0000the tide \u{1D11E} rings.';
  const q = await h.quote(p, { premise });
  const result = await h.launch(p, q);
  assert.ok(result.status === 'admitted', JSON.stringify([result, h.errors]));
  const [row] = await h.rows<{
    direction: string;
    intent: string;
  }>(
    `select c.direction, m.intent from story_configuration c
       join story_play_command m on m.story_id = c.story_id
      where c.story_id = $1 and c.revision = 1`,
    [result.storyId],
  );
  assert.equal(JSON.parse(row!.direction), premise);
  const intent = JSON.parse(row!.intent) as { texts: Record<string, string> };
  assert.equal(intent.texts['premise'], digestOf(premise));
  assert.ok(!row!.intent.includes('Under'));
  const [content] = await h.rows<Frame & { byte_length: number }>(
    `select encoding, payload, byte_length::int from story_play_content
      where story_id = $1 and digest = $2`,
    [result.storyId, digestOf(premise)],
  );
  assert.equal(await decodeChain([content!], digestOf(premise)), premise);
  assert.equal(content!.byte_length, Buffer.byteLength(premise, 'utf8'));
});

// Quote.

test('an expired quote is refused and writes nothing', async () => {
  const p = await h.player();
  const q = await h.quote(p, {}, { ttlSeconds: 1 });
  await h.expired(q.expiresAt);
  assert.deepEqual(
    await writesNothing(() => h.launch(p, q)),
    refused('quote_expired'),
  );
});

test('another actor, launch id, selection or caps are refused', async () => {
  const p = await h.player();
  const other = await h.player();
  const q = await h.quote(p);
  const invalid = refused('quote_invalid');
  const caps = writerAdmissionPolicy({
    ...ROUTE,
    capMicrousd: { ...ROUTE.capMicrousd, opening: '21' },
  });
  const cases = {
    actor: () => h.launch(other, q),
    launchId: () => h.launch(p, q, {}, { launchId: randomUUID() }),
    selection: () =>
      h.launch(p, q, {}, { selection: { ...q.selection, premise: 'Else.' } }),
    caps: () =>
      h.launch(p, q, {
        authority: {
          scripted: { ...SCRIPTED_DEV_AUTHORITY.scripted!, policy: caps },
        },
      }),
  };
  for (const [name, run] of Object.entries(cases)) {
    assert.deepEqual(await writesNothing(run), invalid, name);
  }
});

test('a previous key verifies while it is in the ring', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  const rotated = {
    current: KEY_2,
    previous: [{ ...KEY_1, retiredAt: new Date().toISOString() }],
  };
  assert.deepEqual(
    await writesNothing(() =>
      h.launch(p, q, { keys: { current: KEY_2, previous: [] } }),
    ),
    refused('quote_invalid'),
  );
  assert.equal((await h.launch(p, q, { keys: rotated })).status, 'admitted');
});

// Finance.

test('synthetic funding admits only a designated account, within its allowance', async () => {
  const designated = await h.player('40');
  const ordinary = await h.player();
  const funding = readSyntheticFunding({
    STORY_SYNTHETIC_FUNDING: 'enabled',
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: designated.accountId,
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    MODELS_TRANSPORT: 'scripted',
  })!;
  // Provisioned and sponsored through Usage, but not designated.
  const denied = await h.quote(ordinary);
  const refusal = await writesNothing(() =>
    h.launch(ordinary, denied, {
      authority: {
        scripted: { ...SCRIPTED_DEV_AUTHORITY.scripted!, funding },
      },
    }),
  );
  assert.equal(refusal.status, 'refused', JSON.stringify(h.errors));

  for (let i = 0; i < 2; i += 1) {
    const r = await h.launch(designated, await h.quote(designated), {
      authority: {
        scripted: { ...SCRIPTED_DEV_AUTHORITY.scripted!, funding },
      },
    });
    assert.equal(r.status, 'admitted', JSON.stringify([r, h.errors]));
  }
  // The published cap still holds once the reservations have used it.
  const third = await h.quote(designated);
  assert.deepEqual(
    await writesNothing(() =>
      h.launch(designated, third, {
        authority: {
          scripted: { ...SCRIPTED_DEV_AUTHORITY.scripted!, funding },
        },
      }),
    ),
    refused('insufficient_allowance'),
  );
});

test('combined affordability below initialization and opening admits nothing', async () => {
  const p = await h.player('29');
  const q = await h.quote(p);
  assert.deepEqual(
    await writesNothing(() => h.launch(p, q)),
    refused('insufficient_allowance'),
    JSON.stringify(h.errors),
  );
});

test('two stories of one account share the allowance without a story policy', async () => {
  // Each launch needs 30 free and holds its initialization cap of 10.
  const p = await h.player('40');
  for (let i = 0; i < 2; i += 1) {
    const r = await h.launch(p, await h.quote(p));
    assert.equal(r.status, 'admitted', JSON.stringify([r, h.errors]));
  }
  const third = await h.quote(p);
  assert.deepEqual(
    await writesNothing(() => h.launch(p, third)),
    refused('insufficient_allowance'),
  );
  assert.deepEqual(
    await h.rows(
      `select count(*)::int as n from usage_policy_revision where scope_kind = 'story'`,
    ),
    [{ n: 0 }],
  );
});

test('an unacknowledged commit is commitUnknown and the status answers from durable state', async () => {
  const p = await h.player();
  // Committed, then the acknowledgement is lost.
  const committed = await h.quote(p);
  const lost: LaunchDeps['financeTransaction'] = async (db, body) => {
    await financeTransaction(db, body);
    return { status: 'commitUnknown' };
  };
  assert.deepEqual(await h.launch(p, committed, { financeTransaction: lost }), {
    status: 'commitUnknown',
  });
  const found = await status(p, committed, committed.quoteToken);
  assert.ok(found.status === 'found', JSON.stringify(found));
  assert.equal(found.launch.phase, 'queued');

  // Never committed, with the same answer from T0.
  const rolledBack = await h.quote(p);
  const aborted: LaunchDeps['financeTransaction'] = async (db, body) => {
    await assert.rejects(
      financeTransaction(db, async (tx, fin) => {
        await body(tx, fin);
        throw new Error('abort');
      }),
      /abort/,
    );
    return { status: 'commitUnknown' };
  };
  await writesNothing(async () =>
    assert.deepEqual(
      await h.launch(p, rolledBack, { financeTransaction: aborted }),
      { status: 'commitUnknown' },
    ),
  );
  assert.deepEqual(await status(p, rolledBack, rolledBack.quoteToken), {
    status: 'launch_unknown',
    certainAfter: rolledBack.expiresAt,
  });
});

test('a held finance lock times the launch out with no rows', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const holding = new Promise<void>((resolve) => (locked = resolve));
  const holder = financeTransaction(h.db, async () => {
    locked();
    await held;
  });
  try {
    await bounded(holding, 10_000);
    assert.deepEqual(
      await writesNothing(() => bounded(h.launch(p, q), 10_000)),
      refused('transaction_failed'),
    );
  } finally {
    release();
    await holder;
  }
});

// Conclusive absence.

async function commandLocks(): Promise<{ granted: number; waiting: number }> {
  const su = await h.superuser();
  try {
    const { rows } = await su.query(
      `select count(*) filter (where granted)::int as granted,
              count(*) filter (where not granted)::int as waiting
         from pg_locks
        where locktype = 'advisory' and objsubid = 2 and classid::bigint = $1
          and database = (select oid from pg_database where datname = current_database())`,
      [STORY_COMMAND_LOCK_CLASS],
    );
    return rows[0] as { granted: number; waiting: number };
  } finally {
    await su.end();
  }
}

/** A T0 paused after its expiry check, holding the command-key lock. */
async function pausedLaunch(who: Player) {
  const q = await h.quote(who, {}, { ttlSeconds: 2 });
  let reached!: () => void;
  const paused = new Promise<void>((resolve) => (reached = resolve));
  let release!: (commit: boolean) => void;
  const gate = new Promise<boolean>((resolve) => (release = resolve));
  const t0 = h.launch(
    who,
    q,
    {
      holdPermitted: async () => {
        reached();
        // `false` refuses the launch, which rolls T0 back.
        return gate;
      },
    },
    { openingPolicy: 'hold' },
  );
  await bounded(
    Promise.race([
      paused,
      t0.then((r) => assert.fail(`T0 did not pause: ${JSON.stringify(r)}`)),
    ]),
    10_000,
  );
  return { q, t0, release };
}

async function waitForWaiter(): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if ((await commandLocks()).waiting > 0) {
      return;
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.fail('the status read never waited on the command-key lock');
}

test('while the quote lives the status read takes no advisory lock', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  const su = await h.superuser();
  try {
    // Held exclusively elsewhere: a read that took it would wait.
    await su.query('begin');
    await su.query('select pg_advisory_xact_lock($1, hashtext($2))', [
      STORY_COMMAND_LOCK_CLASS,
      `${p.actor.userId}${q.launchId}`,
    ]);
    const read = await bounded(status(p, q, q.quoteToken), 1_000);
    assert.deepEqual(read, {
      status: 'launch_unknown',
      certainAfter: q.expiresAt,
    });
    assert.deepEqual(await commandLocks(), { granted: 1, waiting: 0 });
  } finally {
    await su.end();
  }
});

for (const commit of [true, false]) {
  test(`an expired status read waits for a T0 that ${commit ? 'commits' : 'rolls back'}`, async () => {
    const p = await h.player();
    const { q, t0, release } = await pausedLaunch(p);
    let read: ReturnType<typeof status> | undefined;
    try {
      await h.expired(q.expiresAt);
      read = status(p, q, q.quoteToken);
      await waitForWaiter();
    } finally {
      release(commit);
    }
    const [launched, answer] = await bounded(Promise.all([t0, read!]), 10_000);
    if (commit) {
      assert.equal(launched.status, 'admitted', JSON.stringify(launched));
      assert.ok(answer.status === 'found', JSON.stringify(answer));
      assert.equal(answer.launch.launchId, q.launchId);
    } else {
      assert.deepEqual(launched, refused('hold_not_permitted'));
      assert.deepEqual(answer, { status: 'launch_not_admitted' });
      assert.deepEqual(
        await writesNothing(() =>
          h.launch(
            p,
            q,
            { holdPermitted: async () => true },
            { openingPolicy: 'hold' },
          ),
        ),
        refused('quote_expired'),
      );
    }
  });
}

test('a status read that waits over two seconds for the lock stays unknown', async () => {
  const p = await h.player();
  const { q, t0, release } = await pausedLaunch(p);
  try {
    await h.expired(q.expiresAt);
    const started = Date.now();
    assert.deepEqual(await bounded(status(p, q, q.quoteToken), 10_000), {
      status: 'launch_unknown',
      certainAfter: q.expiresAt,
    });
    assert.ok(Date.now() - started >= 1_900);
  } finally {
    release(false);
    await t0;
  }
});

test('no token, a forged, rotated-out or foreign one prove nothing', async () => {
  const p = await h.player();
  const other = await h.player();
  const q = await h.quote(p, {}, { ttlSeconds: 1 });
  await h.expired(q.expiresAt);
  const unknown = { status: 'launch_unknown' };
  const forged = `${q.quoteToken.slice(0, -4)}AAAA`;
  assert.deepEqual(await status(p, q), unknown);
  assert.deepEqual(await status(p, q, forged), unknown);
  assert.deepEqual(
    await status(p, q, q.quoteToken, {
      keys: { current: KEY_2, previous: [] },
    }),
    unknown,
  );
  assert.deepEqual(await status(other, q, q.quoteToken), unknown);
  assert.deepEqual(await status(p, q, q.quoteToken), {
    status: 'launch_not_admitted',
  });

  // Another actor's receipt answers as a missing one.
  const admitted = await h.quote(p);
  assert.equal((await h.launch(p, admitted)).status, 'admitted');
  assert.deepEqual(await status(other, admitted), unknown);
  assert.deepEqual(
    await status(other, admitted, admitted.quoteToken),
    await status(other, { ...admitted, launchId: randomUUID() }),
  );
});

// Prepared launch.

test('a prepared launch publishes the authored opening with no attempt or Usage row', async () => {
  const p = await h.player();
  const q = await h.quotePrepared(p);
  const { result, delta } = await added(() => h.launch(p, q));
  assert.ok(result.status === 'admitted', JSON.stringify(result));
  assert.equal(delta['story'], 1);
  assert.equal(delta['story_play_admission'], 1);
  assert.equal(delta['story_publication'], 1);
  assert.equal(delta['story_play_attempt'], undefined);
  assert.equal(delta['usage_operation'], undefined);

  const found = h.release.resolveExperience(h.experiencePin);
  assert.ok(found.status === 'ok');
  const [config] = await h.rows<{
    direction: string;
    creative_settings: Record<string, unknown>;
  }>(
    `select direction, creative_settings, prepared_key, prepared_version, prepared_digest
       from story_configuration where story_id = $1 and revision = 1`,
    [result.storyId],
  );
  const { direction, creative_settings: settings, ...pin } = config!;
  assert.equal(JSON.parse(direction), bellText('START.md'));
  assert.deepEqual(pin, {
    prepared_key: h.experiencePin.key,
    prepared_version: h.experiencePin.version,
    prepared_digest: h.experiencePin.digest,
  });
  assert.deepEqual(settings['inventionCeiling'], found.value.inventionMaximum);
  assert.deepEqual(
    settings['locks'],
    [...found.value.locks].sort(),
    JSON.stringify(settings),
  );
  assert.deepEqual(
    await h.rows(
      `select a.purpose, p.sequence::int, p.provenance, p.attempt_id
         from story_play_admission a join story_publication p on p.admission_id = a.id
        where a.story_id = $1`,
      [result.storyId],
    ),
    [
      {
        purpose: 'prepared-opening',
        sequence: 1,
        provenance: 'authored',
        attempt_id: null,
      },
    ],
  );
});

test('client-supplied release facts and bodies are refused', async () => {
  const p = await h.player();
  const q = await h.quotePrepared(p);
  assert.ok(q.selection.kind === 'prepared');
  const custom = q.selection.supportedCustomization;
  const settings = custom.creativeSettings;
  const selections = {
    ceiling: {
      ...q.selection,
      supportedCustomization: {
        ...custom,
        creativeSettings: {
          ...settings,
          inventionCeiling: settings.invention,
        },
      },
    },
    locks: {
      ...q.selection,
      supportedCustomization: { ...custom, locks: [] },
    },
    origin: { ...q.selection, origin: { kind: 'prepared' } },
    text: { ...q.selection, direction: 'Client text.' },
  };
  for (const [name, selection] of Object.entries(selections)) {
    assert.deepEqual(
      await writesNothing(() => h.launch(p, q, {}, { selection })),
      refused('invalid_selection'),
      name,
    );
    const quoted = await quoteLaunch(
      h.db,
      {
        authority: SCRIPTED_DEV_AUTHORITY,
        storyRuntime: SCRIPTED_DEV_RUNTIME,
        keys: KEYS,
        release: h.release,
      },
      p.actor,
      selection,
    );
    assert.deepEqual(quoted, refused('invalid_selection'), name);
  }
  assert.deepEqual(
    await writesNothing(() =>
      h.launch(p, q, {}, { publication: { passage: 'Client body.' } }),
    ),
    refused('invalid_selection'),
  );
});

test('a publication refused after story creation leaves no row', async () => {
  const p = await h.player();
  const q = await h.quotePrepared(p);
  const bad = altered(h.release, h.experiencePin, (held) => {
    held.opening.passage += ' ';
  });
  // The launch reads the release twice before publication reads it again.
  const turning = (later: StarterRelease['resolveExperience']) => {
    let reads = 0;
    return {
      ...h.release,
      resolveExperience: (pin) =>
        ++reads > 2 ? later(pin) : h.release.resolveExperience(pin),
    } satisfies StarterRelease;
  };
  // A delisting-like change is the typed refusal; held bytes that do not verify are a
  // server fault and propagate.
  const stale = turning(() => ({ status: 'stale' }) as never);
  assert.deepEqual(
    await writesNothing(() => h.launch(p, q, { release: stale })),
    refused('selection_stale'),
  );
  await writesNothing(() =>
    assert.rejects(
      h.launch(p, q, { release: turning(bad.resolveExperience) }),
      (error) =>
        error instanceof PublicationRefusal && error.code === 'corrupt',
    ),
  );
});

test('an identical command replays after delisting and after the quote expires', async () => {
  const p = await h.player();
  const q = await h.quotePrepared(p, { ttlSeconds: 2 });
  const first = await h.launch(p, q);
  assert.ok(first.status === 'admitted', JSON.stringify(first));
  await h.expired(q.expiresAt);
  const release = await delistedRelease();
  assert.deepEqual(await writesNothing(() => h.launch(p, q, { release })), {
    ...first,
    status: 'replayed',
  });
});
