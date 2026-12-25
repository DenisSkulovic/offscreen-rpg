import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { IMAGE, refused, ROUTE } from './contract-case.js';
import type { StartCase } from './contract-case.js';

/** Reading an estimate's record: which are due, its one correction, and when it is read again. */
export function reconciliationContract(start: StartCase): void {
  test('USG-234 USG-68 USG-73 USG-172 USG-173 USG-175 an estimate with an identity is due at once to a claim of its provider, which keeps it from the next', async () => {
    const c = await start();
    const operationId = await c.opened();
    const { attemptId, effectId } = await c.estimated(operationId, 'k1');
    const unnamed = await c.authorized(operationId, 'k2');
    await c.settle(unnamed, {
      costUsd: '0.00008',
      effectId: null,
      basis: 'estimated',
    });
    const reported = await c.authorized(operationId, 'k3');
    await c.settle(reported, { costUsd: '0.00008', effectId: randomUUID() });
    const all = [attemptId, unnamed, reported];

    const claims = [
      await c.claim(all, 100, 60, IMAGE.provider),
      await c.claim(all),
      await c.claim(all),
    ];

    expect(claims).toStrictEqual([
      [],
      [
        {
          attemptId,
          effectId,
          ...ROUTE,
          host: null,
          amountMicrousd: 100n,
          endedAt: expect.stringMatching(
            /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/,
          ) as unknown,
        },
      ],
      [],
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledMicrousd: 240n,
    });
  });

  test('USG-234 USG-74 USG-177 USG-178 USG-181 USG-182 USG-183 USG-184 a correction moves the cost up or down once, and gives an open operation its room', async () => {
    const c = await start();
    const operationId = await c.opened();
    const down = await c.estimated(operationId, 'k1');
    const up = await c.estimated(operationId, 'k2');

    const answers = [
      await c.correct(down.attemptId, '0.0000301'),
      // Above the 100 reserved: booked in full.
      await c.correct(up.attemptId, '0.00025', { input_tokens: 9 }),
      await c.correct(up.attemptId, '0.000250'),
      await c.correct(up.attemptId, '0.0001'),
    ];

    expect(answers).toStrictEqual([
      { kind: 'corrected', costMicrousd: 31n, deltaMicrousd: -49n },
      { kind: 'corrected', costMicrousd: 250n, deltaMicrousd: 170n },
      { kind: 'existing' },
      { kind: 'conflict' },
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledUsd: '0.0002801',
      settledMicrousd: 281n,
      heldMicrousd: 1219n,
      attempts: [
        {
          costMicrousd: 31n,
          costBasis: 'reported',
          effectId: down.effectId,
          measurements: { input_tokens: 7 },
        },
        {
          costMicrousd: 250n,
          costBasis: 'reported',
          effectId: up.effectId,
          measurements: { input_tokens: 9 },
        },
      ],
    });
    await expect(
      c.claim([down.attemptId, up.attemptId]),
    ).resolves.toStrictEqual([]);
  });

  test('USG-234 USG-180 a closed operation is corrected under a freeze, and holds nothing', async () => {
    const c = await start();
    const operationId = await c.opened();
    const { attemptId } = await c.estimated(operationId, 'k1');
    await c.close(operationId, 'delivered');
    await c.subject.setFrozen(c.accountId, true);

    const answer = await c.correct(attemptId, '0.00012');

    expect(answer).toStrictEqual({
      kind: 'corrected',
      costMicrousd: 120n,
      deltaMicrousd: 40n,
    });
    await expect(c.readMoney(operationId)).resolves.toStrictEqual({
      settled: 120n,
      reserved: 0n,
      unreserved: 0n,
      held: 0n,
    });
  });

  test('USG-234 USG-163 an estimate that arrives after the correction changes nothing', async () => {
    const c = await start();
    const operationId = await c.opened();
    const { attemptId, effectId } = await c.estimated(operationId, 'k1');
    await c.correct(attemptId, '0.00012');

    const answer = await c.settle(attemptId, {
      costUsd: '0.00008',
      effectId,
      basis: 'estimated',
    });

    expect(answer).toStrictEqual({ kind: 'settled', warnings: [] });
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledMicrousd: 120n,
      attempts: [{ costUsd: '0.00012', costBasis: 'reported' }],
    });
  });

  test('USG-234 USG-75 a read without a cost is moved to a later time', async () => {
    const c = await start();
    const { attemptId } = await c.estimated(await c.opened(), 'k1');

    const answer = await c.postpone(attemptId);

    expect(answer).toMatchObject({
      kind: 'postponed',
      readAfter: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/,
      ) as unknown,
    });
  });

  test('USG-234 USG-74 USG-187 USG-188 reads end at once for a record of another identity, and a late reported cost still corrects', async () => {
    const c = await start();
    const { attemptId } = await c.estimated(await c.opened(), 'k1');

    const ended = await c.postpone(attemptId, true);
    const claimed = await c.claim([attemptId]);
    const again = await c.postpone(attemptId);
    const corrected = await c.correct(attemptId, '0.00001');

    expect([ended, again]).toStrictEqual([
      { kind: 'ended' },
      { kind: 'ended' },
    ]);
    expect(claimed).toStrictEqual([]);
    expect(corrected).toStrictEqual({
      kind: 'corrected',
      costMicrousd: 10n,
      deltaMicrousd: -70n,
    });
  });

  test('USG-234 USG-185 USG-189 USG-269 USG-273 what is missing, not settled or out of bounds is neither corrected nor postponed', async () => {
    const c = await start();
    const held = await c.authorized(await c.opened(), 'k1');

    const answers = [
      await c.correct(held, '0'),
      await c.postpone(held),
      await c.correct(randomUUID(), '0'),
      await c.postpone(randomUUID()),
      await c.correct(held, '-1'),
      await c.postpone('not an id'),
    ];

    expect(answers).toStrictEqual([
      refused('not_settled'),
      refused('not_settled'),
      refused('attempt_missing'),
      refused('attempt_missing'),
      refused('invalid_input'),
      refused('invalid_input'),
    ]);
  });

  test.each([
    { limit: 0, seconds: 60 },
    { limit: 101, seconds: 60 },
    { limit: 1, seconds: 0 },
    { limit: 1, seconds: 3601 },
  ])(
    'USG-234 USG-73 USG-173 USG-269 a claim of $limit reads for $seconds seconds is refused',
    async ({ limit, seconds }) => {
      const c = await start();

      const answer = await c.claim([], limit, seconds);

      expect(answer).toStrictEqual(refused('invalid_input'));
    },
  );
}
