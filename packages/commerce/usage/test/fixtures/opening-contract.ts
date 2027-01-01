import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import {
  ALLOCATIONS,
  ContractCase,
  FUTURE,
  IMAGE,
  refused,
  ROUTE,
  STORY,
} from './contract-case.js';
import type { StartCase } from './contract-case.js';

const ROUTES = ALLOCATIONS.map(({ maxMicrousd: _, ...route }) => route);

/** Finding the payer, opening an operation and binding it. */
export function openingContract(start: StartCase): void {
  test('USG-234 USG-1 USG-76 a payer is found by its user, and an unknown one is refused', async () => {
    const c = await start();
    const { accounts } = c.subject.usage;

    const payers = [
      await c.run((tx, fin) => accounts.lockPayer(tx, fin, c.payer.userId)),
      await c.run((tx, fin) => accounts.lockPayer(tx, fin, randomUUID())),
    ];

    expect(payers).toStrictEqual([
      { kind: 'payer', accountId: c.accountId },
      refused('payer_missing'),
    ]);
  });

  test('USG-234 USG-285 USG-294 USG-13 a check of an opening is answered for a payer that may spend, and refused while spending is frozen', async () => {
    const c = await start();
    const ask = (userId = c.payer.userId) =>
      c.subject.usage.operations.checkOpening(c.subject.db, {
        userId,
        mode: 'scripted',
        purpose: 'purpose',
        routes: ROUTES,
      });

    const free = await ask();
    const unknown = await ask(randomUUID());
    await c.subject.setFrozen(c.accountId, true);

    expect([free, unknown, await ask()]).toStrictEqual([
      { kind: 'ok' },
      refused('payer_missing'),
      refused('frozen'),
    ]);
  });

  test('USG-234 USG-113 USG-114 USG-211 an opened operation has the facts it was opened with and holds all its allocations', async () => {
    const c = await start();
    const taskKey = randomUUID();

    const operationId = await c.opened({ taskKey, bound: false });

    const view = await c.read(operationId);
    expect(view).toMatchObject({
      operationId,
      taskKey,
      mode: 'scripted',
      accountId: c.accountId,
      actorId: 'actor',
      purpose: 'purpose',
      subjectId: STORY,
      execution: null,
      capMicrousd: 1500n,
      maxAttempts: 3,
      closedAt: null,
      outcome: null,
      settledUsd: '0',
      settledMicrousd: 0n,
      reservedMicrousd: 0n,
      unreservedMicrousd: 1500n,
      heldMicrousd: 1500n,
      allocations: [
        { ...IMAGE, capMicrousd: 500n },
        { ...ROUTE, capMicrousd: 1000n },
      ],
      attempts: [],
    });
    expect(Date.parse(view?.deadline ?? '')).toBe(Date.parse(FUTURE));
  });

  test('USG-234 USG-11 USG-121 USG-122 a task opens one operation: the same request finds it, another one conflicts, and neither changes money', async () => {
    const c = await start();
    const taskKey = randomUUID();
    const operationId = await c.opened({ taskKey });

    const again = [
      await c.open({ taskKey }),
      await c.open({ taskKey, allocations: ALLOCATIONS.toReversed() }),
      await c.open({ taskKey, maxAttempts: 4 }),
      await c.open({ taskKey, allocations: ALLOCATIONS.slice(1) }),
    ];

    expect(again).toStrictEqual([
      { kind: 'existing', operationId },
      { kind: 'existing', operationId },
      { kind: 'conflict' },
      { kind: 'conflict' },
    ]);
    await expect(c.readMoney(operationId)).resolves.toStrictEqual({
      settled: 0n,
      reserved: 0n,
      unreserved: 1500n,
      held: 1500n,
    });
  });

  test('USG-234 USG-307 a transaction that has settled a cost opens no operation and is rolled back, and still finds the one of a repeated request', async () => {
    const c = await start();
    const taskKey = randomUUID();
    const operationId = await c.opened({ taskKey });
    const calls = [
      await c.authorized(operationId, 'call-1'),
      await c.authorized(operationId, 'call-2'),
    ] as const;
    const cost = { costUsd: '0.00005', effectId: null };

    const found = await c.settleAndOpen(calls[0], cost, { taskKey });
    const opening = c.settleAndOpen(calls[1], cost, {});

    await expect(opening).rejects.toThrow(
      'opens an operation after it moved a total',
    );
    expect(found).toStrictEqual({ kind: 'existing', operationId });
    await expect(c.readMoney(operationId)).resolves.toMatchObject({
      settled: 50n,
      reserved: 100n,
    });
  });

  test('USG-234 USG-13 USG-120 USG-264 USG-267 USG-269 an unknown payer and an input out of bounds open nothing', async () => {
    const c = await start();
    const taskKey = randomUUID();
    const unknown = new ContractCase(c.subject, {
      userId: 'nobody',
      accountId: randomUUID(),
    });

    const answers = [
      await unknown.open({ taskKey }),
      await c.open({ taskKey, maxAttempts: 0 }),
      await c.open({ taskKey, allocations: [] }),
    ];

    expect(answers).toStrictEqual([
      refused('payer_missing'),
      refused('invalid_input'),
      refused('invalid_input'),
    ]);
    const { db, usage } = c.subject;
    await expect(
      usage.reports.findOperation(db, { taskKey }),
    ).resolves.toBeUndefined();
  });

  test('USG-234 USG-287 USG-290 a fourth open operation of one mode and purpose is too many, to an opening and to a check of it; a repeated key and another purpose are still answered', async () => {
    const c = await start();
    const { operations } = c.subject.usage;
    const taskKey = randomUUID();
    const first = await c.opened({ taskKey, bound: false });
    await c.opened({ bound: false });
    await c.opened({ bound: false });
    const ask = (purpose: string) =>
      operations.checkOpening(c.subject.db, {
        userId: c.payer.userId,
        mode: 'scripted',
        purpose,
        routes: ROUTES,
      });

    const answers = [
      await c.open(),
      await ask('purpose'),
      await ask('another'),
      await c.open({ taskKey }),
    ];

    expect(answers).toStrictEqual([
      refused('too_many_open'),
      refused('too_many_open'),
      { kind: 'ok' },
      { kind: 'existing', operationId: first },
    ]);
  });

  test('USG-234 USG-288 a closed operation gives its place back, unless a call of it is still authorized', async () => {
    const c = await start();
    const sent = await c.opened();
    await c.authorized(sent, 'call');
    const idle = await c.opened();
    await c.opened();

    await c.close(sent, 'failed');
    const held = await c.open();
    await c.close(idle, 'failed');
    const freed = await c.open();

    expect([held, freed.kind]).toStrictEqual([
      refused('too_many_open'),
      'opened',
    ]);
  });

  test('USG-234 USG-14 USG-125 USG-126 USG-272 an operation is bound to one execution, once', async () => {
    const c = await start();
    const operationId = await c.opened({ bound: false });

    const answers = [
      await c.bind(operationId),
      await c.bind(operationId),
      await c.bind(operationId, 'other'),
      await c.bind(randomUUID()),
    ];

    expect(answers).toStrictEqual([
      { kind: 'bound' },
      { kind: 'bound' },
      { kind: 'conflict' },
      refused('operation_missing'),
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      execution: 'exec-1',
    });
  });

  test('USG-234 USG-14 a closed operation is bound no more', async () => {
    const c = await start();
    const operationId = await c.opened({ bound: false });
    await c.close(operationId, 'failed', null);

    const answer = await c.bind(operationId);

    expect(answer).toStrictEqual(refused('operation_closed'));
  });
}
