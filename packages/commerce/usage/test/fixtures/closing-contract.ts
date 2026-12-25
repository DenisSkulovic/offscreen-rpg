import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { EXECUTION, refused, ROUTE } from './contract-case.js';
import type { StartCase } from './contract-case.js';

/** Closing an operation, delivering its result, reading it, and what a failed transaction leaves. */
export function closingContract(start: StartCase): void {
  test('USG-234 USG-33 USG-127 USG-199 USG-200 USG-201 USG-202 an operation closes once, under its execution, releasing what was only reserved', async () => {
    const c = await start();
    const operationId = await c.opened();
    await c.reserved(operationId, 'k1');
    await c.authorized(operationId, 'k2');

    const answers = [
      await c.close(operationId, 'failed', null),
      await c.close(operationId, 'failed'),
      await c.close(operationId, 'failed'),
      await c.close(operationId, 'delivered'),
    ];

    expect(answers).toStrictEqual([
      refused('execution_mismatch'),
      { kind: 'closed' },
      { kind: 'closed' },
      { kind: 'conflict' },
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      outcome: 'failed',
      reservedMicrousd: 100n,
      unreservedMicrousd: 0n,
      heldMicrousd: 100n,
      attempts: [{ state: 'released' }, { state: 'authorized' }],
    });
  });

  test('USG-234 USG-33 USG-127 USG-272 an operation that was never bound closes only when none is named', async () => {
    const c = await start();
    const unbound = await c.opened({ bound: false });

    const answers = [
      await c.close(unbound, 'failed'),
      await c.close(unbound, 'delivered', null),
      await c.close(randomUUID(), 'failed'),
    ];

    expect(answers).toStrictEqual([
      refused('execution_mismatch'),
      { kind: 'closed' },
      refused('operation_missing'),
    ]);
  });

  test('USG-234 USG-168 USG-200 a call that was sent is settled after the closure, and its operation then holds nothing', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.authorized(operationId, 'k1');
    await c.close(operationId, 'failed');

    const answer = await c.settle(attemptId, {
      costUsd: '0.00005',
      effectId: null,
    });

    expect(answer).toStrictEqual({ kind: 'settled', warnings: [] });
    await expect(c.readMoney(operationId)).resolves.toStrictEqual({
      settled: 50n,
      reserved: 0n,
      unreserved: 0n,
      held: 0n,
    });
  });

  test('USG-234 USG-58 USG-206 USG-207 USG-208 USG-209 a result is deliverable while its operation is open and none of its calls is, also when a cost is an estimate', async () => {
    const c = await start();
    const operationId = await c.opened();
    await c.estimated(operationId, 'k1');

    const clear = await c.readDeliverability(operationId);
    await c.reserved(operationId, 'k2');
    await c.authorized(operationId, 'k3');
    const blocked = await c.readDeliverability(operationId);
    await c.close(operationId, 'failed');
    const closed = await c.readDeliverability(operationId);
    const absent = await c.readDeliverability(randomUUID());

    expect([clear, blocked, closed, absent]).toStrictEqual([
      { kind: 'clear' },
      { kind: 'blocked', reasons: ['attempt_reserved', 'attempt_authorized'] },
      { kind: 'closed' },
      { kind: 'absent' },
    ]);
  });

  test('USG-234 USG-35 an operation is read by its id and by its task key alike, and one that does not exist is absent', async () => {
    const c = await start();
    const taskKey = randomUUID();
    await c.opened();
    const operationId = await c.opened({ taskKey });
    const { db, usage } = c.subject;

    const byKey = await usage.reports.findOperation(db, { taskKey });
    const byId = await c.read(operationId);
    const absent = await c.read(randomUUID());

    expect(byKey?.operationId).toBe(operationId);
    expect(byKey).toStrictEqual(byId);
    expect(absent).toBeUndefined();
  });

  test('USG-234 USG-235 USG-260 a body that throws leaves nothing, and its error reaches the caller', async () => {
    const c = await start();
    const operationId = await c.opened();
    const error = new Error('the caller failed');
    const { usage, db } = c.subject;

    const failing = usage.finance.financeTransaction(db, async (tx, fin) => {
      await usage.attempts.reserveAttempt(tx, fin, {
        operationId,
        execution: EXECUTION,
        attemptKey: 'k1',
        ...ROUTE,
        amountMicrousd: 100n,
      });
      throw error;
    });

    await expect(failing).rejects.toBe(error);
    await expect(c.read(operationId)).resolves.toMatchObject({ attempts: [] });
  });

  test('USG-234 USG-44 a call outside its transaction throws', async () => {
    const c = await start();
    const { accounts } = c.subject.usage;
    const { tx, fin } = await c.run((held, lock) =>
      Promise.resolve({ tx: held, fin: lock }),
    );

    const call = accounts.lockPayer(tx, fin, c.payer.userId);

    await expect(call).rejects.toThrow('outside its financeTransaction');
  });
}
