import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AuthorityDenied } from '@offscreen/stories';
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
import {
  attemptRow,
  attemptView,
  operationRow,
  selectedRows,
  USAGE_OPERATION as OPERATION,
} from '../fixtures/usage-rows.js';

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
    execute: (query: SQL) => {
      const built = new PgDialect().sqlToQuery(query);
      statements.push(built.sql);
      params.push(built.params);
      // The finance transaction restores the lock timeout it read.
      if (built.sql.includes("current_setting('lock_timeout')")) {
        return Promise.resolve({ rows: [{ previous: '0' }] });
      }
      return Promise.resolve({ rows: answer(built.sql) });
    },
  } as unknown as Tx;
  const select = (projection?: object) => ({
    from: (table: Table) => {
      const rows = Promise.resolve(
        selectedRows(projection, tables[getTableName(table)] ?? []),
      );
      const chain = Object.assign(rows, {
        where: () => chain,
        orderBy: () => chain,
        limit: () => chain,
        innerJoin: () => chain,
        for: () => chain,
      });
      return chain;
    },
  });
  Object.assign(tx, {
    select,
    selectDistinct: select,
    selectDistinctOn: (_on: unknown, projection?: object) => select(projection),
  });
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
type Capture = Parameters<typeof admissionCompositionDigest>[2];
const capture: Capture = {
  profile: { revisionId: 'rev', skillVersionIds: ['skill'] },
};
const run = { namespace: 'n', workflowId: 'w', runId: 'r' };

const openingDigest = admissionCompositionDigest(policy, 'opening', capture);

async function bindWith(
  row: Record<string, unknown>,
  commitFails = 0,
  bound: { status: 'bound' } | { status: 'conflict' } = { status: 'bound' },
) {
  const digest = await openingDigest;
  const fake = fakeDb(
    (text) =>
      text.includes('select m.story_id')
        ? [
            {
              story_id: 's',
              purpose: 'opening',
              composition_digest: digest,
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
      usage_operation: [operationRow()],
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
      readCapture: () => Promise.resolve(capture),
      bindExecution: () => {
        binds += 1;
        return Promise.resolve(bound);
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
  const writes = fake.written();
  const [started, workingSet] = writes;
  assert.ok(started !== undefined && workingSet !== undefined);
  assert.match(started, /start_state = 'started'/);
  assert.match(workingSet, /insert into working_set .*on conflict/s);
});

test('bindAttempt refuses when the operation mode disagrees with story execution mode', async () => {
  const digest = await openingDigest;
  const fake = fakeDb(
    (text) =>
      text.includes('select m.story_id')
        ? [
            {
              story_id: 's',
              purpose: 'opening',
              composition_digest: digest,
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
      usage_operation: [operationRow({ mode: 'live' })],
    },
  );
  const result = await bindAttempt(
    fake.db,
    {
      authority: {
        scripted: policy,
      },
      readCapture: () => Promise.resolve(capture),
      bindExecution: () => Promise.resolve({ status: 'bound' }),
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
  // Usage already holds another Run for the operation.
  const conflicting = await bindWith({}, 0, { status: 'conflict' });
  assert.deepEqual(conflicting.result, {
    status: 'committed',
    value: { kind: 'refused', reason: 'run_conflict' },
  });
  assert.deepEqual(conflicting.fake.written(), []);
});

test('bindAttempt reruns an unknown commit once', async () => {
  const { result, binds } = await bindWith({}, 1);
  assert.equal(binds, 2);
  assert.equal(result.status, 'committed');
});

const settled = attemptView('settled');
const released = attemptView('released');
const operation = (
  attempts: Parameters<typeof closeVerdict>[0]['attempts'],
  extra: { open?: boolean } = {},
) => ({
  closedAt: extra.open ? null : '2026-01-01T00:00:00.000Z',
  attempts,
});

test('the failed_known predicate table', () => {
  const failed = { status: 'failed_known' };
  const held = (reason: string) => ({ status: 'held', reason });
  assert.deepEqual(closeVerdict(operation([]), false), failed);
  assert.deepEqual(closeVerdict(operation([settled, released]), false), failed);
  // A settled attempt with an open flag.
  assert.deepEqual(
    closeVerdict(operation([attemptView('settled', ['overrun'])]), false),
    held('open_incident'),
  );
  // H-DUR-05: whatever the cleanup claimed, a reserved or possibly sent attempt holds.
  for (const state of ['authorized', 'reserved'] as const) {
    assert.deepEqual(
      closeVerdict(operation([settled, attemptView(state)]), false),
      held('unsettled_attempt'),
    );
  }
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
      if (text.includes('select m.story_id')) {
        return [{ story_id: 's' }];
      }
      if (text.includes('select status, executor_ref')) {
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
      usage_operation: [operationRow({ closedAt: '2026-01-01T00:00:00.000Z' })],
      usage_attempt: attempts,
    },
  );
  let closes = 0;
  const result = await closeAttempt(
    fake.db,
    { attemptId: 'a', executorRef, outcome: { failureCode: 'limit' } },
    {
      closeOperation: () => {
        closes += 1;
        return Promise.resolve(closed);
      },
    },
  );
  return { fake, result, closes };
}

const unsent = attemptRow('usage-1', 'released');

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
  const stepStatement = fake.statements[step];
  assert.ok(stepStatement);
  assert.match(stepStatement, /status = 'reserved'/);
  assert.match(stepStatement, /reason = 'released_unsent'/);
  assert.deepEqual(fake.params[step], ['a', ['usage-1']]);
});

test('closeAttempt keeps a sealed attempt sealed and holds an unresolved one', async () => {
  const sealed = await closeWith('sealed', [unsent]);
  assert.deepEqual(sealed.result, {
    status: 'committed',
    value: { kind: 'sealed' },
  });
  assert.equal(sealed.fake.written().length, 1);
  const sealedWrite = sealed.fake.written()[0];
  assert.ok(sealedWrite);
  assert.match(sealedWrite, /story_play_step/);

  const unresolved = await closeWith('running', [
    attemptRow('x', 'authorized'),
  ]);
  assert.deepEqual(unresolved.result, {
    status: 'committed',
    value: { kind: 'held', reason: 'unsettled_attempt' },
  });
  assert.equal(unresolved.fake.written().length, 1);
  const heldWrite = unresolved.fake.written()[0];
  assert.ok(heldWrite);
  assert.match(heldWrite, /status = 'held'/);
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
    (error) => error instanceof AuthorityDenied,
  );
});

/** Publication runs the real Usage clearance over these facts. */
async function publishWith(
  facts: {
    status?: string;
    closedAt?: string | null;
    attemptState?: 'reserved' | 'authorized' | 'settled' | 'released';
    flagged?: boolean;
    publication?: Rows;
    refusal?: 'content-erased';
    commitLost?: boolean;
  } = {},
) {
  const publication = facts.publication ?? [];
  const fake = fakeDb(
    (text) => {
      if (text.includes('select status, executor_ref')) {
        return [
          {
            status: facts.status ?? 'sealed',
            executor_ref: 'exec',
            admission_id: 'adm',
            usage_operation_id: OPERATION,
          },
        ];
      }
      if (text.includes('from story_publication')) {
        return publication;
      }
      return [];
    },
    {
      usage_operation: [
        operationRow({
          closedAt:
            facts.closedAt === undefined
              ? '2026-01-01T00:00:00.000Z'
              : facts.closedAt,
        }),
      ],
      usage_attempt: [attemptRow('attempt', facts.attemptState ?? 'settled')],
      usage_flag: facts.flagged
        ? [{ attemptId: 'attempt', kind: 'unknown_outcome' }]
        : [],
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
      prepare: () => Promise.resolve({} as never),
      publish: () => {
        bodies += 1;
        if (facts.refusal) {
          throw new PublicationRefusal(facts.refusal);
        }
        return Promise.resolve({
          publicationId: 'pub',
          sequence: 2,
          replayed: false,
        });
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
    [{ closedAt: null }, 'operation_open'],
    [{ attemptState: 'authorized' }, 'attempt_authorized'],
    [{ attemptState: 'reserved' }, 'attempt_reserved'],
    [{ flagged: true }, 'flag_unresolved'],
  ] as const) {
    const blocked = await publishWith(facts);
    assert.deepEqual(blocked.result, { kind: 'blocked', reasons: [reason] });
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
