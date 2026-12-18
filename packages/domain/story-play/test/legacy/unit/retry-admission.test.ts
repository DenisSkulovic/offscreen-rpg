import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  admitRetryAttempt,
  readRetryTarget,
  type RetryTarget,
} from '../../../src/legacy/commands/retry.js';
import { AdmissionRefused } from '../../../src/legacy/commands/refusals.js';
import { financeTransaction } from '@offscreen/usage/composition';
import { writerAdmissionPolicy } from '../../../src/legacy/writing/route-policy.js';
import { selectAnswer } from '../../fixtures/scripted-world.js';

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const POLICY = writerAdmissionPolicy({
  transport: 'scripted',
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
});

const target: RetryTarget = {
  storyId: ID,
  attemptId: ID,
  admissionId: ID,
  purpose: 'opening',
  compositionDigest: null,
  configurationRevision: 1,
  usageOperationId: ID,
};

function dbWith(tables: Record<string, readonly object[]>) {
  const { db, statements } = scriptedDatabase(({ text }) => {
    if (text.includes('current_setting')) {
      return [{ previous: '0' }];
    }
    return selectAnswer(text, (table) => tables[table] ?? []) ?? [];
  });
  return { db, statements };
}

const refusalOf = async (
  tables: Record<string, readonly object[]>,
  over: Partial<RetryTarget> = {},
) => {
  const { db, statements } = dbWith(tables);
  const error = await financeTransaction(db, (tx, fin) =>
    admitRetryAttempt(
      {
        tx,
        fin,
        actorId: 'user-1',
        accountId: ID,
        memberId: ID,
        intent: 'x',
        policy: POLICY,
      },
      { ...target, ...over },
    ),
  ).catch((e: unknown) => e);
  return { error, statements };
};

test('Explicit retry: a retry is refused unless the named attempt is the latest and a known failure', async () => {
  const cases: (readonly object[])[] = [
    [],
    [{ id: OTHER, ordinal: 2, status: 'failed_known' }],
    [{ id: ID, ordinal: 1, status: 'held' }],
    [{ id: ID, ordinal: 1, status: 'sealed' }],
  ];
  for (const attempts of cases) {
    const { error, statements } = await refusalOf({
      story_play_attempt: attempts,
    });
    assert.ok(error instanceof AdmissionRefused);
    assert.equal(error.refusal, 'retry_not_eligible');
    assert.ok(statements.every(({ text }) => !text.includes('insert')));
  }
});

test('Explicit retry: an attempt that never opened an operation is not retryable', async () => {
  const { error } = await refusalOf(
    { story_play_attempt: [{ id: ID, ordinal: 1, status: 'failed_known' }] },
    { usageOperationId: null },
  );
  assert.ok(error instanceof AdmissionRefused);
  assert.equal(error.refusal, 'retry_not_eligible');
});

test('Explicit retry: the retry target is the named attempt of this story and a writer phase', async () => {
  const row = {
    'story_play_admission.id': ID,
    purpose: 'opening',
    compositionDigest: null,
    configurationRevision: 3,
    usageOperationId: OTHER,
  };
  const read = async (rows: readonly object[]) => {
    const { db } = dbWith({ story_play_attempt: rows });
    return db.transaction((tx) => readRetryTarget(tx, ID, OTHER));
  };
  const { 'story_play_admission.id': admissionId, ...columns } = row;
  assert.deepEqual(await read([row]), {
    ...columns,
    admissionId,
    storyId: ID,
    attemptId: OTHER,
    purpose: 'opening',
  });
  assert.equal(await read([]), undefined);
  assert.equal(
    await read([{ ...row, purpose: 'not-a-writer-phase' }]),
    undefined,
  );
});
