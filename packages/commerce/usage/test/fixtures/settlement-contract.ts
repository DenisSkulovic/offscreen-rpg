import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { IMAGE, refused } from './contract-case.js';
import type { StartCase } from './contract-case.js';

const SETTLED = { kind: 'settled', warnings: [] };
const IGNORED = { kind: 'settled', warnings: ['report_ignored'] };

/** Naming the provider's effect of a call, and what the call cost. */
export function settlementContract(start: StartCase): void {
  test('USG-234 USG-22 USG-25 USG-29 USG-147 USG-150 USG-154 USG-155 USG-160 USG-170 USG-210 USG-211 each cost is booked exactly with its basis, identity and measurements, and one above the reservation is warned about', async () => {
    const c = await start();
    const operationId = await c.opened({ maxAttempts: 4 });
    const effectId = randomUUID();
    const first = await c.authorized(operationId, 'k1');
    const second = await c.authorized(operationId, 'k2');
    const third = await c.authorized(operationId, 'k3');
    await c.authorized(operationId, 'k4');

    const answers = [
      await c.settle(first, {
        costUsd: '0.0000501',
        effectId,
        measurements: { input_tokens: 7 },
      }),
      await c.settle(second, { costUsd: '0.0002', effectId: null }),
      await c.settle(third, {
        costUsd: '0',
        effectId: null,
        basis: 'estimated',
      }),
    ];

    expect(answers).toStrictEqual([
      SETTLED,
      { kind: 'settled', warnings: ['overrun'] },
      SETTLED,
    ]);
    const booked = { state: 'settled', settledBy: 'runtime' };
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledUsd: '0.0002501',
      settledMicrousd: 251n,
      reservedMicrousd: 100n,
      unreservedMicrousd: 1149n,
      heldMicrousd: 1249n,
      attempts: [
        {
          ...booked,
          attemptKey: 'k1',
          costUsd: '0.0000501',
          costMicrousd: 51n,
          costBasis: 'reported',
          effectId,
          measurements: { input_tokens: 7 },
        },
        {
          ...booked,
          attemptKey: 'k2',
          costUsd: '0.0002',
          costMicrousd: 200n,
          costBasis: 'reported',
          effectId: null,
          measurements: null,
        },
        {
          ...booked,
          attemptKey: 'k3',
          costUsd: '0',
          costMicrousd: 0n,
          costBasis: 'estimated',
          effectId: null,
          measurements: null,
        },
        {
          attemptKey: 'k4',
          state: 'authorized',
          costUsd: null,
          costMicrousd: null,
          costBasis: null,
          effectId: null,
          settledBy: null,
        },
      ],
    });
  });

  test('USG-234 USG-24 USG-151 USG-156 USG-157 the last identity named for a call is kept, moves no money and stays when its cost names none', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.authorized(operationId, 'k1');
    const effectId = randomUUID();

    const answers = [
      await c.recordEffect(attemptId, randomUUID()),
      await c.recordEffect(attemptId, effectId),
      await c.recordEffect(attemptId, effectId),
    ];
    const named = await c.read(operationId);
    await c.settle(attemptId, { costUsd: '0.0001', effectId: null });
    const settled = await c.read(operationId);

    const recorded = { kind: 'recorded' };
    expect(answers).toStrictEqual([recorded, recorded, recorded]);
    expect(named).toMatchObject({
      reservedMicrousd: 100n,
      settledMicrousd: 0n,
      heldMicrousd: 1500n,
      attempts: [{ state: 'authorized', effectId }],
    });
    expect(settled).toMatchObject({ attempts: [{ effectId }] });
  });

  test('USG-234 USG-26 USG-158 an identity that another attempt holds is claimed, and the attempt stays without it', async () => {
    const c = await start();
    const operationId = await c.opened();
    const effectId = randomUUID();
    await c.recordEffect(await c.authorized(operationId, 'k1'), effectId);
    const next = await c.authorized(operationId, 'k2');

    const answer = await c.recordEffect(next, effectId);

    expect(answer).toStrictEqual({ kind: 'claimed' });
    await expect(c.read(operationId)).resolves.toMatchObject({
      attempts: [{ effectId }, { effectId: null }],
    });
  });

  test('USG-234 USG-26 an identity of one provider is free for the call of another', async () => {
    const c = await start();
    const operationId = await c.opened();
    const effectId = randomUUID();
    await c.recordEffect(await c.authorized(operationId, 'k1'), effectId);
    await c.reserve(operationId, 'k2', IMAGE);
    const view = await c.read(operationId);
    const other = view?.attempts[1]?.attemptId ?? '';
    await c.authorize(other);

    const answer = await c.recordEffect(other, effectId);

    expect(answer).toStrictEqual({ kind: 'recorded' });
  });

  test('USG-234 USG-28 USG-159 USG-269 USG-273 only an authorized attempt takes an identity or a cost', async () => {
    const c = await start();
    const operationId = await c.opened();
    const reserved = await c.reserved(operationId, 'k1');
    const settled = await c.authorized(operationId, 'k2');
    const zero = { costUsd: '0', effectId: null };
    await c.settle(settled, zero);

    const answers = [
      await c.settle(reserved, zero),
      await c.settle(randomUUID(), zero),
      await c.settle(reserved, { costUsd: '-1', effectId: null }),
      await c.recordEffect(reserved, randomUUID()),
      await c.recordEffect(settled, randomUUID()),
      await c.recordEffect(randomUUID(), randomUUID()),
      await c.recordEffect(reserved, ''),
    ];

    expect(answers).toStrictEqual([
      refused('not_authorized'),
      refused('attempt_missing'),
      refused('invalid_input'),
      refused('not_authorized'),
      refused('not_authorized'),
      refused('attempt_missing'),
      refused('invalid_input'),
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledUsd: '0',
      reservedMicrousd: 100n,
    });
  });

  test('USG-234 USG-27 USG-163 USG-167 a reported cost stays: the same one is no news, an estimate changes nothing and another report is ignored', async () => {
    const c = await start();
    const operationId = await c.opened();
    const effectId = randomUUID();
    const attemptId = await c.authorized(operationId, 'k1');
    await c.settle(attemptId, { costUsd: '0.0001', effectId });

    const answers = [
      await c.settle(attemptId, { costUsd: '0.00010', effectId }),
      await c.settle(attemptId, { costUsd: '0.0001', effectId: null }),
      await c.settle(attemptId, {
        costUsd: '0.00002',
        effectId,
        basis: 'estimated',
      }),
      await c.settle(attemptId, { costUsd: '0.00002', effectId }),
      await c.settle(attemptId, {
        costUsd: '0.0001',
        effectId: randomUUID(),
      }),
    ];

    expect(answers).toStrictEqual([
      SETTLED,
      SETTLED,
      SETTLED,
      IGNORED,
      IGNORED,
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledMicrousd: 100n,
      attempts: [{ costUsd: '0.0001', costBasis: 'reported', effectId }],
    });
  });

  test('USG-234 USG-161 USG-162 a cost that names the identity of another attempt is booked without it and warns once', async () => {
    const c = await start();
    const operationId = await c.opened();
    const effectId = randomUUID();
    const holder = await c.authorized(operationId, 'k1');
    await c.settle(holder, { costUsd: '0.0001', effectId });
    const attemptId = await c.authorized(operationId, 'k2');
    const outcome = { costUsd: '0.00003', effectId };

    const answers = [
      await c.settle(attemptId, outcome),
      await c.settle(attemptId, outcome),
    ];

    expect(answers).toStrictEqual([
      { kind: 'settled', warnings: ['effect_claimed'] },
      SETTLED,
    ]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledMicrousd: 130n,
      attempts: [{ effectId }, { effectId: null }],
    });
  });

  test('USG-234 USG-68 USG-152 a cost whose provider named contradicting identities leaves the attempt with none, and no record is read for it', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.authorized(operationId, 'k1');
    await c.recordEffect(attemptId, randomUUID());

    await c.settle(attemptId, {
      costUsd: '0.0001',
      effectId: null,
      basis: 'estimated',
      contradictoryEffect: true,
    });

    await expect(c.read(operationId)).resolves.toMatchObject({
      attempts: [{ state: 'settled', effectId: null }],
    });
    await expect(c.claim([attemptId])).resolves.toStrictEqual([]);
  });

  test('USG-234 USG-164 an estimate takes the identity a later estimate names, and its record falls due', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.authorized(operationId, 'k1');
    const estimate = { costUsd: '0.0001', basis: 'estimated' as const };
    const effectId = randomUUID();
    await c.settle(attemptId, { ...estimate, effectId: null });

    const answer = await c.settle(attemptId, {
      ...estimate,
      costUsd: '0.0009',
      effectId,
    });

    expect(answer).toStrictEqual(SETTLED);
    await expect(c.read(operationId)).resolves.toMatchObject({
      attempts: [{ costUsd: '0.0001', effectId }],
    });
    await expect(c.claim([attemptId])).resolves.toMatchObject([{ effectId }]);
  });

  test('USG-234 USG-165 USG-166 USG-167 a report corrects an estimate and names the identity it lacks, once, and a report of another effect is ignored', async () => {
    const c = await start();
    const operationId = await c.opened();
    const attemptId = await c.authorized(operationId, 'k1');
    const effectId = randomUUID();
    await c.settle(attemptId, {
      costUsd: '0.0001',
      effectId: null,
      basis: 'estimated',
    });
    const named = await c.estimated(operationId, 'k2');

    const answers = [
      await c.settle(attemptId, { costUsd: '0.00003', effectId }),
      // It is the attempt's one correction: the record's figure has nothing left to change.
      await c.correct(attemptId, '0.00003'),
      await c.settle(named.attemptId, {
        costUsd: '0.00003',
        effectId: randomUUID(),
      }),
    ];

    expect(answers).toStrictEqual([SETTLED, { kind: 'existing' }, IGNORED]);
    await expect(c.read(operationId)).resolves.toMatchObject({
      settledMicrousd: 110n,
      attempts: [
        { costUsd: '0.00003', costBasis: 'reported', effectId },
        {
          costUsd: '0.00008',
          costBasis: 'estimated',
          effectId: named.effectId,
        },
      ],
    });
    await expect(c.claim([attemptId])).resolves.toStrictEqual([]);
  });
}
