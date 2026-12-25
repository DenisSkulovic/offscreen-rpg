import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  authorizeAttempt,
  financeTransaction,
  findOperation,
  settleAttempt,
} from '../fixtures/funded.js';
import type { OperationView, Outcome } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
  reserved,
  run,
  show,
} from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

function effect(): string {
  return `gen-${randomUUID()}`;
}

async function settle(
  attemptId: string,
  outcome: Outcome,
): ReturnType<typeof settleAttempt> {
  return await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, { attemptId, outcome }),
  );
}

async function view(operationId: string): Promise<OperationView> {
  return must(await findOperation(t.db, { operationId }));
}

test('USG-19 USG-139 only one call authorizes an attempt, however many race', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await reserved(t.db, operationId, 100n);
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      financeTransaction(t.db, (tx, fin) =>
        authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
      ),
    ),
  );
  const kinds = results.map((r) =>
    r.kind === 'committed' ? r.value.kind : r.kind,
  );
  assert.equal(
    kinds.filter((s) => s === 'authorized').length,
    1,
    show(results),
  );
  assert.equal(
    kinds.filter((s) => s === 'not_reserved').length,
    7,
    show(results),
  );
});

test('USG-29 USG-47 USG-169 measurements are stored and reported as given, and never change the cost', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    allocations: [
      {
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 500n,
      },
      {
        source: 'image',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 500n,
      },
    ],
  });
  const text = await authorized(t.db, operationId, 300n, 'llm');
  const image = await authorized(t.db, operationId, 300n, 'image');
  await settle(text, {
    costUsd: '0.0001',
    effectId: effect(),
    measurements: { input_tokens: 1200, output_tokens: 300 },
  });
  await settle(image, {
    costUsd: '0.0002',
    effectId: effect(),
    measurements: { images: 1 },
  });
  const op = await view(operationId);
  assert.deepEqual(
    op.attempts.map((a) => [a.source, a.measurements, a.costMicrousd]),
    [
      ['llm', { input_tokens: 1200, output_tokens: 300 }, 100n],
      ['image', { images: 1 }, 200n],
    ],
  );
  const tooMany = Object.fromEntries(
    Array.from({ length: 21 }, (_, i) => [`m${String(i)}`, i]),
  );
  const third = await authorized(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(third, {
      costUsd: '0.0001',
      effectId: effect(),
      measurements: tooMany,
    }),
    {
      kind: 'refused',
      code: 'invalid_input',
    },
  );
});
