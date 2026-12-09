import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AuthorityDenied, type ConfigurationCapture } from '@offscreen/stories';
import type { Db, Tx } from '@offscreen/db';
import { admissionCompositionDigest } from '../../src/writing/composition-digest.js';
import { bindAttempt, executorRefOf } from '../../src/writing/attempts/bind.js';
import {
  closeAttempt,
  closeVerdict,
} from '../../src/writing/attempts/close.js';
import { publishAttempt } from '../../src/publication/publish-attempt.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import { PublicationRefusal } from '../../src/publication/prepare.js';

type Rows = Record<string, unknown>[];

/** Statements are answered by their text, builder selects by their table. */
function fakeDb(
  answer: (text: string) => Rows,
  tables: Record<string, Rows> = {},
  commitFails = 0,
) {
  const statements: string[] = [];
  const params: unknown[][] = [];
  const tx = {
    execute: async (query: SQL) => {
      const built = new PgDialect().sqlToQuery(query);
      statements.push(built.sql);
      params.push(built.params);
      return { rows: answer(built.sql) };
    },
    select: () => ({
      from: (table: Table) => {
        const rows = Promise.resolve(tables[getTableName(table)] ?? []);
        const chain = Object.assign(rows, {
          where: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          innerJoin: () => chain,
        });
        return chain;
      },
    }),
  } as unknown as Tx;
  let failures = commitFails;
  const db = {
    transaction: async <T>(run: (t: Tx) => Promise<T>) => {
      const value = await run(tx);
      if (failures > 0 && statements.some((s) => /^\s*update/.test(s))) {
        failures -= 1;
        throw new Error('commit lost');
      }
      return value;
    },
  } as unknown as Db;
  const written = () => statements.filter((s) => /^\s*(update|insert)/.test(s));
  return { db, statements, params, written };
}

const policy = writerAdmissionPolicy({
  transport: 'scripted',
  routeId: 'route',
  routeVersion: '1',
  providerId: 'provider',
  modelId: 'model',
  issuer: 'issuer',
  billingNamespace: 'ns',
  endpoint: 'https://provider.invalid/v1',
  priceVersion: '1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '100', opening: '100', continuation: '100' },
});
const capture = {
  profile: { revisionId: 'rev', skillVersionIds: ['skill'] },
} as unknown as ConfigurationCapture;
const run = { namespace: 'n', workflowId: 'w', runId: 'r' };
const OPERATION = '00000000-0000-4000-8000-000000000001';
const INVOCATION = '00000000-0000-4000-8000-000000000002';

async function bindWith(
  row: Record<string, unknown>,
  commitFails = 0,
  bound: { status: 'bound' } | { status: 'denied'; reason: 'run_conflict' } = {
    status: 'bound',
  },
) {
  const fake = fakeDb(
    (text) =>
      /select m\.story_id/.test(text)
        ? [
            {
              story_id: 's',
              purpose: 'opening',
              composition_digest: admissionCompositionDigest(
                policy,
                'opening',
                capture,
              ),
              status: 'running',
              executor_ref: null,
              usage_operation_id: OPERATION,
              admission_id: 'm',
              opening_policy: null,
              ...row,
            },
          ]
        : [],
    {
      story_play_admission: [
        {
          executionMode: 'scripted',
          baseSequence: 0,
          storyId: 's',
        },
      ],
      usage_operation: [
        {
          actorId: 'u',
          expiresAt: '2027-01-01T00:00:00.000Z',
          routeId: policy.opening.routeId,
          routeVersion: policy.opening.routeVersion,
          priceDigest: policy.opening.priceDigest,
          transport: 'scripted',
        },
      ],
      usage_lane: [{ transport: 'scripted' }],
    },
    commitFails,
  );
  let binds = 0;
  const result = await bindAttempt(
    fake.db,
    {
      authority: {
        scripted: policy,
      },
      readCapture: async () => capture,
      bindRun: async () => {
        binds += 1;
        return bound;
      },
    },
    { attemptId: 'a', run },
  );
  return { fake, result, binds };
}

test('bindAttempt records the exact Run in Usage and executor_ref', async () => {
  const { fake, result, binds } = await bindWith({});
  assert.deepEqual(result, {
    status: 'committed',
    value: {
      kind: 'bound',
      storyId: 's',
      userId: 'u',
      purpose: 'opening',
      executorRef: executorRefOf(run),
      admissionId: 'm',
      openingPolicy: null,
      deadline: '2027-01-01T00:00:00.000Z',
    },
  });
  assert.equal(binds, 1);
  assert.equal(fake.written().length, 2);
  assert.match(fake.written()[0]!, /start_state = 'started'/);
  assert.match(fake.written()[1]!, /insert into working_set .*on conflict/s);
});

test('bindAttempt refuses when the durable operation lane transport disagrees with story execution mode', async () => {
  const fake = fakeDb(
    (text) =>
      /select m\.story_id/.test(text)
        ? [
            {
              story_id: 's',
              purpose: 'opening',
              composition_digest: admissionCompositionDigest(
                policy,
                'opening',
                capture,
              ),
              status: 'running',
              executor_ref: null,
              usage_operation_id: OPERATION,
              admission_id: 'm',
              opening_policy: null,
            },
          ]
        : [],
    {
      story_play_admission: [
        {
          executionMode: 'scripted',
          baseSequence: 0,
          storyId: 's',
        },
      ],
      usage_operation: [
        {
          actorId: 'u',
          expiresAt: '2027-01-01T00:00:00.000Z',
          routeId: policy.opening.routeId,
          routeVersion: policy.opening.routeVersion,
          priceDigest: policy.opening.priceDigest,
          transport: 'live',
        },
      ],
      usage_lane: [{ transport: 'live' }],
    },
  );
  const result = await bindAttempt(
    fake.db,
    {
      authority: {
        scripted: policy,
      },
      readCapture: async () => capture,
      bindRun: async () => ({ status: 'bound' }),
    },
    { attemptId: 'a', run },
  );
  assert.deepEqual(result, {
    status: 'committed',
    value: { kind: 'refused', reason: 'manifest_mismatch' },
  });
  assert.deepEqual(fake.written(), []);
});

test('bindAttempt refuses without a Usage bind or a write', async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ composition_digest: null }, 'manifest_mismatch'],
    [{ composition_digest: '0'.repeat(64) }, 'manifest_mismatch'],
    [{ executor_ref: 'other' }, 'run_conflict'],
    [{ status: 'held' }, 'attempt_not_running'],
  ];
  for (const [row, reason] of cases) {
    const { fake, result, binds } = await bindWith(row);
    assert.deepEqual(result, {
      status: 'committed',
      value: { kind: 'refused', reason },
    });
    assert.equal(binds, 0);
    assert.deepEqual(fake.written(), []);
  }
  const denied = await bindWith({}, 0, {
    status: 'denied',
    reason: 'run_conflict',
  });
  assert.deepEqual(denied.fake.written(), []);
});

test('bindAttempt reruns an unknown commit once', async () => {
  const { result, binds } = await bindWith({}, 1);
  assert.equal(binds, 2);
  assert.equal(result.status, 'committed');
});

const settled = { state: 'settled', disposition: 'settled' } as const;
const released = {
  state: 'released',
  disposition: 'definitelyUnsent',
} as const;
const operation = (
  attempts: Parameters<typeof closeVerdict>[0]['attempts'],
  extra: { held?: boolean; pending?: string; open?: boolean } = {},
) => ({
  closedToNew: !extra.open,
  held: extra.held ?? false,
  totals: { pendingMicrousd: extra.pending ?? '0' },
  attempts,
});

test('the failed_known predicate table', () => {
  const failed = { status: 'failed_known' };
  const held = (reason: string) => ({ status: 'held', reason });
  assert.deepEqual(closeVerdict(operation([]), false), failed);
  assert.deepEqual(closeVerdict(operation([settled, released]), false), failed);
  // A settled attempt with an open incident.
  assert.deepEqual(
    closeVerdict(
      operation([{ state: 'settled', disposition: 'held' }], { held: true }),
      false,
    ),
    held('open_incident'),
  );
  // H-DUR-05: whatever the cleanup claimed, an uncertain or committed attempt holds.
  for (const [state, disposition] of [
    ['uncertain', 'uncertain'],
    ['dispatch_committed', 'pending'],
    ['reserved', 'pending'],
  ] as const) {
    assert.deepEqual(
      closeVerdict(operation([settled, { state, disposition }]), false),
      held('unsettled_attempt'),
    );
  }
  assert.deepEqual(
    closeVerdict(operation([settled], { pending: '1' }), false),
    held('finance_not_cleared'),
  );
  assert.deepEqual(
    closeVerdict(operation([settled], { open: true }), false),
    held('finance_not_cleared'),
  );
  assert.deepEqual(
    closeVerdict(operation([settled]), true),
    held('unresolved_tool_effect'),
  );
});

async function closeWith(
  status: string,
  attempts: Record<string, unknown>[],
  closed: { status: 'closed' | 'conflict' } = { status: 'closed' },
  executorRef = 'exec',
) {
  const fake = fakeDb(
    (text) => {
      if (/select m\.story_id/.test(text)) {
        return [{ story_id: 's' }];
      }
      if (/select status, executor_ref/.test(text)) {
        return [
          {
            status,
            executor_ref: 'exec',
            usage_operation_id: OPERATION,
            failure_code: 'stored',
          },
        ];
      }
      return [];
    },
    {
      usage_operation: [
        {
          actorId: 'u',
          accountId: 'acc',
          purpose: 'opening',
          executionBinding: { executionInvocationId: INVOCATION },
        },
      ],
    },
  );
  let closes = 0;
  const result = await closeAttempt(
    fake.db,
    { attemptId: 'a', executorRef, outcome: { failureCode: 'limit' } },
    {
      closeOperation: async () => {
        closes += 1;
        return closed as { status: 'conflict' };
      },
      inspectOperation: async () =>
        ({
          ...operation([]),
          attempts,
        }) as never,
    },
  );
  return { fake, result, closes };
}

const unsent = { ...released, attemptId: 'usage-1' };

test('closeAttempt fails released step rows in the closing transaction, lock order kept', async () => {
  const { fake, result } = await closeWith('running', [unsent]);
  assert.deepEqual(result, {
    status: 'committed',
    value: { kind: 'failed_known', failureCode: 'limit' },
  });
  const at = (pattern: RegExp) =>
    fake.statements.findIndex((s) => pattern.test(s));
  assert.ok(at(/pg_advisory_xact_lock\(/) < at(/lock_shared/));
  assert.ok(at(/lock_shared/) < at(/for no key update/));
  assert.ok(at(/for no key update/) < at(/update story_play_step/));
  const step = at(/update story_play_step/);
  assert.match(fake.statements[step]!, /status = 'reserved'/);
  assert.match(fake.statements[step]!, /reason = 'released_unsent'/);
  assert.deepEqual(fake.params[step], ['a', ['usage-1']]);
});

test('closeAttempt keeps a sealed attempt sealed and holds an unresolved one', async () => {
  const sealed = await closeWith('sealed', [unsent]);
  assert.deepEqual(sealed.result, {
    status: 'committed',
    value: { kind: 'sealed' },
  });
  assert.equal(sealed.fake.written().length, 1);
  assert.match(sealed.fake.written()[0]!, /story_play_step/);

  const unresolved = await closeWith('running', [
    { attemptId: 'x', state: 'uncertain', disposition: 'uncertain' },
  ]);
  assert.deepEqual(unresolved.result, {
    status: 'committed',
    value: { kind: 'held', reason: 'unsettled_attempt' },
  });
  assert.equal(unresolved.fake.written().length, 1);
  assert.match(unresolved.fake.written()[0]!, /status = 'held'/);
});

test('closeAttempt writes nothing on a replay, a refused close or a foreign executor', async () => {
  const replay = await closeWith('failed_known', []);
  assert.deepEqual(replay.result, {
    status: 'committed',
    value: { kind: 'failed_known', failureCode: 'stored' },
  });
  assert.equal(replay.closes, 0);
  const refused = await closeWith('running', [], { status: 'conflict' });
  assert.deepEqual(refused.result, {
    status: 'committed',
    value: { kind: 'close_refused', reason: 'conflict' },
  });
  assert.deepEqual(refused.fake.written(), []);
  await assert.rejects(
    closeWith('running', [], { status: 'closed' }, 'other'),
    AuthorityDenied,
  );
});

/** Publication runs the real Usage clearance over these facts. */
async function publishWith(
  facts: {
    status?: string;
    closedToNewAt?: string | null;
    attemptState?: string;
    pending?: string;
    publication?: Rows;
    refusal?: 'content-erased';
    commitLost?: boolean;
  } = {},
) {
  const publication = facts.publication ?? [];
  const fake = fakeDb(
    (text) => {
      if (/select status, executor_ref/.test(text)) {
        return [
          {
            status: facts.status ?? 'sealed',
            executor_ref: 'exec',
            admission_id: 'adm',
            usage_operation_id: OPERATION,
          },
        ];
      }
      if (/from story_publication/.test(text)) {
        return publication;
      }
      if (/t\.cap::text/.test(text)) {
        return [
          { cap: '10', open: false, a: '0', p: facts.pending ?? '0', u: '0' },
        ];
      }
      // Usage's exact incident facts: the attempt has no unresolved hold.
      if (/ as held/.test(text)) {
        return [{ id: 'attempt', held: false, conflict: false }];
      }
      return [];
    },
    {
      usage_operation: [
        {
          actorId: 'u',
          id: OPERATION,
          laneId: 'lane',
          closedToNewAt:
            facts.closedToNewAt === undefined ? 'now' : facts.closedToNewAt,
        },
      ],
      usage_lane: [{ id: 'lane', lastResumeRevision: 0n }],
      usage_attempt: [
        { id: 'attempt', state: facts.attemptState ?? 'settled' },
      ],
    },
  );
  let bodies = 0;
  let transactions = 0;
  const db = {
    transaction: async <T>(work: (t: Tx) => Promise<T>) => {
      transactions += 1;
      const value = await fake.db.transaction(work);
      // The second transaction is the finance one.
      if (facts.commitLost && transactions === 2) {
        publication.push({ id: 'pub', sequence: 2 });
        throw new Error('commit lost');
      }
      return value;
    },
  } as unknown as Db;
  const result = await publishAttempt(
    db,
    { attemptId: 'a', executorRef: 'exec' },
    {
      prepare: async () => ({}) as never,
      publish: async () => {
        bodies += 1;
        if (facts.refusal) {
          throw new PublicationRefusal(facts.refusal);
        }
        return { publicationId: 'pub', sequence: 2, replayed: false };
      },
    },
  );
  return { result, bodies };
}

test('publishAttempt runs the body only on a cleared operation', async () => {
  assert.deepEqual((await publishWith()).result, {
    kind: 'published',
    publicationId: 'pub',
    sequence: 2,
    replayed: false,
  });
  for (const [facts, reason] of [
    [{ closedToNewAt: null }, 'operation_open'],
    [{ attemptState: 'uncertain' }, 'attempt_in_flight'],
    [{ pending: '1' }, 'pending_nonzero'],
  ] as const) {
    const blocked = await publishWith(facts);
    assert.deepEqual(blocked.result, { kind: 'blocked', reason });
    assert.equal(blocked.bodies, 0);
  }
});

test('publishAttempt keeps the refusal code and reads back by admission', async () => {
  assert.deepEqual((await publishWith({ refusal: 'content-erased' })).result, {
    kind: 'refused',
    code: 'content-erased',
  });
  const replayed = {
    kind: 'published',
    publicationId: 'pub',
    sequence: 2,
    replayed: true,
  };
  const published = await publishWith({
    status: 'published',
    publication: [{ id: 'pub', sequence: 2 }],
  });
  assert.deepEqual(published.result, replayed);
  assert.equal(published.bodies, 0);
  assert.deepEqual((await publishWith({ commitLost: true })).result, replayed);
});
