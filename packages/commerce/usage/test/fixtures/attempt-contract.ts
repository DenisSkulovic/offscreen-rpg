import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { IMAGE, refused, ROUTE } from './contract-case.js';
import type { StartCase } from './contract-case.js';

/** A time that is told, whenever it was. */
const TOLD: unknown = expect.any(String);

/** Reserving, authorizing and releasing a provider call, and whether it is clear. */
export function attemptContract(start: StartCase): void {
  test('USG-234 USG-16 USG-128 USG-129 USG-278 a call is reserved with its route, host and quote, inside what its operation holds', async () => {
    const c = await start();
    const operationId = await c.opened();

    const answer = await c.reserve(operationId, 'k1', { host: 'host-a' });

    const view = await c.read(operationId);
    const attemptId = view?.attempts[0]?.attemptId;
    expect(answer).toStrictEqual({ kind: 'reserved', attemptId });
    expect(view?.attempts).toStrictEqual([
      {
        attemptId,
        attemptKey: 'k1',
        ...ROUTE,
        host: 'host-a',
        state: 'reserved',
        amountMicrousd: 100n,
        effectId: null,
        costUsd: null,
        costMicrousd: null,
        costBasis: null,
        measurements: null,
        settledBy: null,
        authorizedAt: null,
        endedAt: null,
      },
    ]);
    await expect(c.readMoney(operationId)).resolves.toStrictEqual({
      settled: 0n,
      reserved: 100n,
      unreserved: 1400n,
      held: 1500n,
    });
  });

  test('USG-234 USG-18 USG-137 a used key finds its attempt with the same facts and conflicts with others', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.reserved(operationId, 'k1');

    const answers = [
      await c.reserve(operationId, 'k1'),
      await c.reserve(operationId, 'k1', { amountMicrousd: 101n }),
      await c.reserve(operationId, 'k1', IMAGE),
    ];

    expect(answers).toStrictEqual([
      { kind: 'existing', attemptId },
      { kind: 'conflict' },
      { kind: 'conflict' },
    ]);
  });

  test('USG-234 USG-62 the host of a call is no part of its route: it is reserved in the one allocation, and its key is found whatever the host', async () => {
    const c = await start();
    const operationId = await c.opened();
    await c.reserve(operationId, 'k1', {
      host: 'host-a',
      amountMicrousd: 1000n,
    });

    const answers = [
      await c.reserve(operationId, 'k1', {
        host: 'host-b',
        amountMicrousd: 1000n,
      }),
      await c.reserve(operationId, 'k2', { host: 'host-b' }),
    ];

    expect(answers).toMatchObject([
      { kind: 'existing' },
      refused('envelope_exceeded'),
    ]);
  });

  test('USG-234 USG-57 USG-138 an expected attempt is only verified, and one that is missing, differs or is not reserved is refused', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.reserved(operationId, 'k1');
    await c.authorized(operationId, 'k2');
    // Another operation's reservation under the key is not this one's.
    await c.reserved(await c.opened(), 'k3');
    const expected = { expect: 'existing' as const };

    const answers = [
      await c.reserve(operationId, 'k1', expected),
      await c.reserve(operationId, 'k1', { ...expected, amountMicrousd: 101n }),
      await c.reserve(operationId, 'k2', expected),
      await c.reserve(operationId, 'k3', expected),
    ];

    expect(answers).toStrictEqual([
      { kind: 'existing', attemptId },
      refused('reservation_mismatch'),
      refused('reservation_mismatch'),
      refused('reservation_mismatch'),
    ]);
    await expect(c.readMoney(operationId)).resolves.toMatchObject({
      reserved: 200n,
    });
  });

  test('USG-234 USG-17 USG-131 USG-133 USG-136 a reservation is refused by its route, the remainder of its own allocation and the number of attempts', async () => {
    const c = await start();
    const operationId = await c.opened({ maxAttempts: 2 });

    const answers = [
      await c.reserve(operationId, 'refused', { item: 'model-b' }),
      await c.reserve(operationId, 'refused', { amountMicrousd: 1001n }),
      await c.reserve(operationId, 'refused', {
        ...IMAGE,
        amountMicrousd: 501n,
      }),
    ];
    await c.reserved(operationId, 'k1', 900n);
    const beyond = await c.reserve(operationId, 'refused', {
      amountMicrousd: 101n,
    });
    await c.reserved(operationId, 'k2', 100n);
    const third = await c.reserve(operationId, 'refused', {
      amountMicrousd: 0n,
    });

    expect([...answers, beyond, third]).toStrictEqual([
      refused('route_mismatch'),
      refused('envelope_exceeded'),
      refused('envelope_exceeded'),
      refused('envelope_exceeded'),
      refused('attempts_exhausted'),
    ]);
    await expect(c.readMoney(operationId)).resolves.toMatchObject({
      reserved: 1000n,
    });
  });

  test('USG-234 USG-15 USG-272 only the bound execution of an operation that exists reserves', async () => {
    const c = await start();
    const operationId = await c.opened();
    const unbound = await c.opened({ bound: false });

    const answers = [
      await c.reserve(operationId, 'k1', { execution: 'other' }),
      await c.reserve(unbound, 'k1'),
      await c.reserve(randomUUID(), 'k1'),
    ];

    expect(answers).toStrictEqual([
      refused('execution_mismatch'),
      refused('execution_mismatch'),
      refused('operation_missing'),
    ]);
  });

  test('USG-234 USG-15 USG-19 USG-139 USG-273 a call is authorized once, by the bound execution', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.reserved(operationId, 'k1');

    const answers = [
      await c.authorize(attemptId, 'other'),
      await c.authorize(attemptId),
      await c.authorize(attemptId),
      await c.authorize(randomUUID()),
    ];

    expect(answers).toStrictEqual([
      refused('execution_mismatch'),
      { kind: 'authorized' },
      { kind: 'not_reserved' },
      refused('attempt_missing'),
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      attempts: [{ state: 'authorized' }],
    });
  });

  test('USG-234 USG-326 each attempt tells when it was authorized and when it ended, or that it was not', async () => {
    const c = await start();
    const operationId = await c.opened({ maxAttempts: 5 });
    await c.reserved(operationId, 'reserved');
    await c.authorized(operationId, 'authorized');
    await c.release(await c.reserved(operationId, 'released-unauthorized'));
    await c.release(await c.authorized(operationId, 'released-unsent'), true);
    await c.settle(await c.authorized(operationId, 'settled'), {
      costUsd: '0',
      effectId: null,
    });
    const closed = await c.opened();
    await c.reserved(closed, 'released-by-closure');
    await c.close(closed, 'failed');

    const views = [await c.read(operationId), await c.read(closed)];

    expect(
      views
        .flatMap((view) => view?.attempts ?? [])
        .map(({ attemptKey, authorizedAt, endedAt }) => ({
          attemptKey,
          authorizedAt,
          endedAt,
        })),
    ).toStrictEqual([
      { attemptKey: 'reserved', authorizedAt: null, endedAt: null },
      {
        attemptKey: 'authorized',
        authorizedAt: TOLD,
        endedAt: null,
      },
      {
        attemptKey: 'released-unauthorized',
        authorizedAt: null,
        endedAt: TOLD,
      },
      {
        attemptKey: 'released-unsent',
        authorizedAt: TOLD,
        endedAt: TOLD,
      },
      {
        attemptKey: 'settled',
        authorizedAt: TOLD,
        endedAt: TOLD,
      },
      {
        attemptKey: 'released-by-closure',
        authorizedAt: null,
        endedAt: TOLD,
      },
    ]);
  });

  test('USG-234 USG-135 a closed operation takes no reservation', async () => {
    const c = await start();
    const operationId = await c.opened();
    await c.close(operationId, 'failed');

    const answer = await c.reserve(operationId, 'k1');

    expect(answer).toStrictEqual(refused('operation_closed'));
  });

  test('USG-234 USG-15 USG-143 USG-144 USG-146 USG-273 a reserved attempt is released once, by the bound execution, and its amount returns', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.reserved(operationId, 'k1');

    const answers = [
      await c.release(attemptId, undefined, 'other'),
      await c.release(attemptId),
      await c.release(attemptId),
      await c.release(randomUUID()),
      await c.settle(attemptId, { costUsd: '0', effectId: null }),
    ];

    expect(answers).toStrictEqual([
      refused('execution_mismatch'),
      { kind: 'released' },
      { kind: 'not_reserved' },
      refused('attempt_missing'),
      refused('not_authorized'),
    ]);
    await expect(c.readMoney(operationId)).resolves.toMatchObject({
      reserved: 0n,
      unreserved: 1500n,
    });
  });

  test('USG-234 USG-21 USG-145 an authorized attempt is released only as not sent and only while no identity is recorded', async () => {
    const c = await start();
    const operationId = await c.opened();
    const unsent = await c.authorized(operationId, 'k1');
    const sent = await c.authorized(operationId, 'k2');
    await c.recordEffect(sent, randomUUID());

    const answers = [
      await c.release(unsent),
      await c.release(unsent, true),
      await c.release(sent, true),
    ];

    expect(answers).toStrictEqual([
      { kind: 'not_reserved' },
      { kind: 'released' },
      { kind: 'not_reserved' },
    ]);
    await expect(c.readMoney(operationId)).resolves.toMatchObject({
      reserved: 100n,
    });
  });

  test('USG-234 USG-70 USG-136 USG-142 USG-196 a freeze refuses opening, a new reservation and an authorization, until it ends', async () => {
    const c = await start();
    const operationId = await c.opened();
    const reserved = await c.reserved(operationId, 'k1');
    await c.subject.setFrozen(c.accountId, true);

    const frozen = [
      await c.open(),
      await c.reserve(operationId, 'k2'),
      await c.authorize(reserved),
    ];
    await c.subject.setFrozen(c.accountId, false);
    const thawed = await c.authorize(reserved);

    expect(frozen).toStrictEqual([
      refused('frozen'),
      refused('frozen'),
      refused('frozen'),
    ]);
    expect(thawed).toStrictEqual({ kind: 'authorized' });
    await expect(c.read(operationId)).resolves.toMatchObject({
      attempts: [{ attemptKey: 'k1' }],
    });
  });

  test('USG-234 USG-197 USG-168 a freeze refuses nothing else', async () => {
    const c = await start();
    const taskKey = randomUUID();
    const operationId = await c.opened({ taskKey });
    const reserved = await c.reserved(operationId, 'k1');
    const authorized = await c.authorized(operationId, 'k2');
    const { accounts } = c.subject.usage;
    await c.subject.setFrozen(c.accountId, true);

    const answers = [
      await c.run((tx, fin) => accounts.lockPayer(tx, fin, c.payer.userId)),
      await c.open({ taskKey }),
      await c.reserve(operationId, 'k1'),
      await c.release(reserved),
      await c.recordEffect(authorized, randomUUID()),
      await c.settle(authorized, { costUsd: '0.00005', effectId: null }),
      await c.readDeliverability(operationId),
      await c.close(operationId, 'failed'),
    ];
    const clearance = await c.clearanceOf(operationId, 'k2');

    expect(answers).toStrictEqual([
      { kind: 'payer', accountId: c.accountId },
      { kind: 'existing', operationId },
      { kind: 'existing', attemptId: reserved },
      { kind: 'released' },
      { kind: 'recorded' },
      { kind: 'settled', warnings: [] },
      { kind: 'clear' },
      { kind: 'closed' },
    ]);
    expect(clearance.kind).toBe('clear');
  });

  test('USG-234 USG-56 USG-203 an attempt is pending until it is settled, then clear with what it cost', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.authorized(operationId, 'k1');
    const effectId = randomUUID();

    const pending = await c.clearanceOf(operationId, 'k1');
    await c.settle(attemptId, { costUsd: '0.0001', effectId });
    const clear = await c.clearanceOf(operationId, 'k1');

    const attempt = { attemptId, amountMicrousd: 100n };
    expect(pending).toStrictEqual({
      kind: 'pending',
      ...attempt,
      state: 'authorized',
      settlement: null,
    });
    expect(clear).toStrictEqual({
      kind: 'clear',
      ...attempt,
      state: 'settled',
      settlement: { costMicrousd: 100n, effectId },
    });
  });

  test('USG-234 USG-204 an attempt of another key or another binding is absent', async () => {
    const c = await start();
    const operationId = await c.opened();
    await c.reserved(operationId, 'k1');
    await c.bind(await c.opened({ bound: false }), 'other');

    const answers = [
      await c.clearanceOf(operationId, 'k1', 'other'),
      await c.clearanceOf(operationId, 'k2'),
    ];

    expect(answers).toStrictEqual([{ kind: 'absent' }, { kind: 'absent' }]);
  });
}
