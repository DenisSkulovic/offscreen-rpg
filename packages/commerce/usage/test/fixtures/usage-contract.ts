// What Usage promises its consumers (USG-72). The same cases run against the fake as unit tests and
// against the real Usage as integration tests, so the fake cannot drift from it.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'vitest';
import type { Db, Tx } from '@offscreen/db';
import type {
  FinanceLock,
  Outcome,
  UsageServices,
} from '../../src/public/composition.index.js';

/** One Usage to hold to the contract. */
export interface ContractSubject {
  readonly db: Db;
  readonly usage: UsageServices;
  /** A new account that may spend what these cases ask for. */
  payer(): Promise<{ readonly userId: string; readonly accountId: string }>;
  setFrozen(accountId: string, frozen: boolean): Promise<void>;
}

const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const IMAGE = { source: 'image', provider: 'fal', item: 'image-a' };
const EXECUTION = 'exec-1';
const FUTURE = '2100-01-01T00:00:00.000Z';
const refused = (code: string) => ({ kind: 'refused', code });

interface Opening {
  readonly maxAttempts?: number;
  readonly taskKey?: string;
  readonly bound?: boolean;
}

/** The calls of one operation of 1,000 micro-USD for text and 500 for images. */
class Case {
  readonly accountId: string;
  constructor(
    readonly subject: ContractSubject,
    readonly payer: { readonly userId: string; readonly accountId: string },
  ) {
    this.accountId = payer.accountId;
  }

  async run<T>(body: (tx: Tx, fin: FinanceLock) => Promise<T>): Promise<T> {
    const { usage, db } = this.subject;
    const result = await usage.finance.financeTransaction(db, body);
    if (result.kind !== 'committed') {
      assert.fail(`the transaction was not committed: ${result.kind}`);
    }
    return result.value;
  }

  open({ maxAttempts = 3, taskKey = randomUUID() }: Opening = {}) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.openOperation(tx, fin, {
        taskKey,
        mode: 'scripted',
        accountId: this.accountId,
        allocations: [
          { ...ROUTE, maxMicrousd: 1_000n },
          { ...IMAGE, maxMicrousd: 500n },
        ],
        maxAttempts,
        deadline: FUTURE,
        actorId: 'actor',
        purpose: 'purpose',
        storyId: 'story-1',
      }),
    );
  }

  bind(operationId: string, execution = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.bindExecution(tx, fin, {
        operationId,
        execution,
      }),
    );
  }

  /** The id of a new operation, bound unless the case says otherwise. */
  async opened(opening: Opening = {}): Promise<string> {
    const answer = await this.open(opening);
    if (answer.kind !== 'opened') {
      assert.fail(`the operation was not opened: ${answer.kind}`);
    }
    if (opening.bound !== false) {
      assert.deepEqual(await this.bind(answer.operationId), {
        kind: 'bound',
      });
    }
    return answer.operationId;
  }

  reserve(
    operationId: string,
    attemptKey: string,
    over: {
      readonly amountMicrousd?: bigint;
      readonly item?: string;
      readonly execution?: string;
      readonly expect?: 'existing';
    } = {},
  ) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.reserveAttempt(tx, fin, {
        operationId,
        execution: EXECUTION,
        attemptKey,
        ...ROUTE,
        amountMicrousd: 100n,
        ...over,
      }),
    );
  }

  async reserved(
    operationId: string,
    attemptKey: string,
    amountMicrousd = 100n,
  ): Promise<string> {
    const answer = await this.reserve(operationId, attemptKey, {
      amountMicrousd,
    });
    if (answer.kind !== 'reserved') {
      assert.fail(`the attempt was not reserved: ${answer.kind}`);
    }
    return answer.attemptId;
  }

  authorize(attemptId: string, execution = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.authorizeAttempt(tx, fin, {
        attemptId,
        execution,
      }),
    );
  }

  async authorized(operationId: string, attemptKey: string): Promise<string> {
    const attemptId = await this.reserved(operationId, attemptKey);
    assert.deepEqual(await this.authorize(attemptId), { kind: 'authorized' });
    return attemptId;
  }

  release(attemptId: string, notSent?: true, execution = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.releaseAttempt(tx, fin, {
        attemptId,
        execution,
        ...(notSent !== undefined && { notSent }),
      }),
    );
  }

  recordEffect(attemptId: string, effectId: string) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.recordEffect(tx, fin, {
        attemptId,
        effectId,
      }),
    );
  }

  settle(attemptId: string, outcome: Outcome) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.settleAttempt(tx, fin, {
        attemptId,
        outcome,
      }),
    );
  }

  /** The claimed reads of these cases' attempts; other cases may have left some due. */
  async claim(
    attemptIds: readonly string[],
    limit = 100,
    claimSeconds = 60,
    provider = ROUTE.provider,
  ) {
    const claimed = await this.run((tx, fin) =>
      this.subject.usage.settlement.claimReconciliations(tx, fin, {
        provider,
        limit,
        claimSeconds,
      }),
    );
    return claimed.kind === 'claimed'
      ? claimed.attempts.filter((a) => attemptIds.includes(a.attemptId))
      : claimed;
  }

  correct(
    attemptId: string,
    costUsd: string,
    measurements?: Record<string, number>,
  ) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.correctAttempt(tx, fin, {
        attemptId,
        costUsd,
        ...(measurements !== undefined && { measurements }),
      }),
    );
  }

  postpone(attemptId: string, otherIdentity?: true) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.postponeReconciliation(tx, fin, {
        attemptId,
        ...(otherIdentity !== undefined && { otherIdentity }),
      }),
    );
  }

  /** An attempt settled at an estimate of 0.00008 USD with its own identity. */
  async estimated(operationId: string, attemptKey: string) {
    const attemptId = await this.authorized(operationId, attemptKey);
    const effectId = randomUUID();
    await this.settle(attemptId, {
      costUsd: '0.00008',
      effectId,
      basis: 'estimated',
      measurements: { input_tokens: 7 },
    });
    return { attemptId, effectId };
  }

  close(
    operationId: string,
    outcome: 'delivered' | 'failed',
    execution: string | null = EXECUTION,
  ) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.closeOperation(tx, fin, {
        operationId,
        execution,
        outcome,
      }),
    );
  }

  clearanceOf(operationId: string, attemptKey: string, binding = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.readAttemptClearance(tx, fin, {
        operationId,
        attemptKey,
        binding,
      }),
    );
  }

  readDeliverability(operationId: string) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.readDeliverability(tx, fin, {
        operationId,
      }),
    );
  }

  read(operationId: string) {
    return this.subject.usage.reports.findOperation(this.subject.db, {
      operationId,
    });
  }
}

/** A cost the provider reported, with its identity. */
const charged = (
  costUsd: string,
  effectId: string | null,
  over: {
    readonly basis?: 'estimated';
    readonly contradictoryEffect?: true;
  } = {},
): Outcome => ({ costUsd, effectId, ...over });

export function usageContract(provide: () => ContractSubject): void {
  const start = async () => {
    const subject = provide();
    return new Case(subject, await subject.payer());
  };

  describe('opening and binding', () => {
    it('USG-1 USG-72 a payer is found by its user, and an unknown one is refused', async () => {
      const c = await start();
      const { usage } = c.subject;
      assert.deepEqual(
        await c.run((tx, fin) =>
          usage.accounts.lockPayer(tx, fin, c.payer.userId),
        ),
        { kind: 'payer', accountId: c.accountId },
      );
      assert.deepEqual(
        await c.run((tx, fin) =>
          usage.accounts.lockPayer(tx, fin, randomUUID()),
        ),
        refused('payer_missing'),
      );
    });

    it('USG-11 USG-72 a task opens one operation: the same request finds it, another one conflicts', async () => {
      const c = await start();
      const taskKey = randomUUID();
      const operationId = await c.opened({ taskKey });
      assert.deepEqual(await c.open({ taskKey }), {
        kind: 'existing',
        operationId,
      });
      assert.deepEqual(await c.open({ taskKey, maxAttempts: 4 }), {
        kind: 'conflict',
      });
    });

    it('USG-13 USG-46 USG-72 an unknown payer and an input out of bounds open nothing', async () => {
      const c = await start();
      const unknown = new Case(c.subject, {
        userId: 'nobody',
        accountId: randomUUID(),
      });
      assert.deepEqual(await unknown.open(), refused('payer_missing'));
      assert.deepEqual(
        await c.open({ maxAttempts: 0 }),
        refused('invalid_input'),
      );
    });

    it('USG-14 USG-72 an operation is bound to one execution, once', async () => {
      const c = await start();
      const other = await c.opened({ bound: false });
      const operationId = await c.opened();
      assert.deepEqual(await c.bind(operationId), { kind: 'bound' });
      assert.equal((await c.read(other))?.execution, null);
      assert.deepEqual(await c.bind(operationId, 'other'), {
        kind: 'conflict',
      });
      assert.deepEqual(
        await c.bind(randomUUID()),
        refused('operation_missing'),
      );
    });
  });

  describe('reserving, authorizing and releasing', () => {
    it('USG-16 USG-18 USG-57 USG-72 a key reserves once: the same facts find it, others conflict or do not match', async () => {
      const c = await start();
      const operationId = await c.opened();
      const attemptId = await c.reserved(operationId, 'k1');
      const existing = { kind: 'existing', attemptId };
      const expect = 'existing' as const;
      const amountMicrousd = 101n;
      assert.deepEqual(await c.reserve(operationId, 'k1'), existing);
      assert.deepEqual(await c.reserve(operationId, 'k1', { amountMicrousd }), {
        kind: 'conflict',
      });
      assert.deepEqual(
        await c.reserve(operationId, 'k1', { expect }),
        existing,
      );
      // Another operation's reservation under the key is not this one's.
      await c.reserved(await c.opened(), 'k2');
      for (const [key, over] of [
        ['k1', { expect, amountMicrousd }],
        ['k2', { expect }],
      ] as const) {
        assert.deepEqual(
          await c.reserve(operationId, key, over),
          refused('reservation_mismatch'),
        );
      }
    });

    it('USG-15 USG-16 USG-17 USG-72 a reservation is refused by its route, execution, remainder and number of attempts', async () => {
      const c = await start();
      const operationId = await c.opened({ maxAttempts: 2 });
      const expectRefusal = async (
        code: string,
        over: Parameters<Case['reserve']>[2],
      ) => {
        assert.deepEqual(
          await c.reserve(operationId, 'refused', over),
          refused(code),
        );
      };
      await expectRefusal('route_mismatch', { item: 'model-b' });
      await expectRefusal('execution_mismatch', { execution: 'other' });
      await expectRefusal('envelope_exceeded', { amountMicrousd: 1_001n });
      await c.reserved(operationId, 'k1', 900n);
      await expectRefusal('envelope_exceeded', { amountMicrousd: 101n });
      await c.reserved(operationId, 'k2', 100n);
      await expectRefusal('attempts_exhausted', { amountMicrousd: 0n });
      const unbound = await c.opened({ bound: false });
      assert.deepEqual(
        await c.reserve(unbound, 'k1'),
        refused('execution_mismatch'),
      );
      assert.deepEqual(
        await c.reserve(randomUUID(), 'k1'),
        refused('operation_missing'),
      );
    });

    it('USG-15 USG-19 USG-20 USG-72 one call is authorized, once, by the bound execution, and not after the closure', async () => {
      const c = await start();
      const operationId = await c.opened();
      const attemptId = await c.reserved(operationId, 'k1');
      assert.deepEqual(
        await c.authorize(attemptId, 'other'),
        refused('execution_mismatch'),
      );
      assert.deepEqual(await c.authorize(attemptId), { kind: 'authorized' });
      assert.deepEqual(await c.authorize(attemptId), {
        kind: 'not_reserved',
      });
      assert.deepEqual(
        await c.authorize(randomUUID()),
        refused('attempt_missing'),
      );
      assert.deepEqual(
        await c.release(attemptId, true, 'other'),
        refused('execution_mismatch'),
      );
      await c.close(operationId, 'failed');
      assert.deepEqual(
        await c.reserve(operationId, 'k2'),
        refused('operation_closed'),
      );
    });

    it('USG-21 USG-72 an authorized attempt is released only as not sent and only while no identity is recorded', async () => {
      const c = await start();
      const operationId = await c.opened();
      const reserved = await c.reserved(operationId, 'k1');
      assert.deepEqual(await c.release(reserved), { kind: 'released' });
      assert.deepEqual(await c.release(reserved), { kind: 'not_reserved' });
      const sent = await c.authorized(operationId, 'k2');
      await c.recordEffect(sent, randomUUID());
      const unsent = await c.authorized(operationId, 'k3');
      assert.deepEqual(await c.release(unsent), { kind: 'not_reserved' });
      assert.deepEqual(await c.release(unsent, true), { kind: 'released' });
      assert.equal((await c.read(operationId))?.unreservedMicrousd, 1_400n);
      assert.deepEqual(await c.release(sent, true), { kind: 'not_reserved' });
      assert.equal((await c.read(operationId))?.reservedMicrousd, 100n);
    });

    it('USG-1 USG-70 USG-72 a freeze refuses opening, reserving and authorizing, and nothing that ends spending', async () => {
      const c = await start();
      const operationId = await c.opened();
      const reserved = await c.reserved(operationId, 'k1');
      const authorized = await c.authorized(operationId, 'k2');
      await c.subject.setFrozen(c.accountId, true);
      const { usage } = c.subject;
      const payer = await c.run((tx, fin) =>
        usage.accounts.lockPayer(tx, fin, c.payer.userId),
      );
      assert.equal(payer.kind, 'payer', 'the freeze is not consulted');
      assert.deepEqual(await c.open(), refused('frozen'));
      assert.deepEqual(await c.reserve(operationId, 'k3'), refused('frozen'));
      assert.deepEqual(await c.authorize(reserved), refused('frozen'));
      assert.deepEqual(await c.reserve(operationId, 'k1'), {
        kind: 'existing',
        attemptId: reserved,
      });
      assert.deepEqual(await c.release(reserved), { kind: 'released' });
      assert.deepEqual(await c.settle(authorized, charged('0.00005', null)), {
        kind: 'settled',
        warnings: [],
      });
      assert.deepEqual(await c.close(operationId, 'failed'), {
        kind: 'closed',
      });
      await c.subject.setFrozen(c.accountId, false);
      assert.equal((await c.open()).kind, 'opened');
    });
  });

  describe('settling', () => {
    it('USG-22 USG-25 USG-35 USG-72 a charge is booked exactly, and one above the reservation is warned about', async () => {
      const c = await start();
      const operationId = await c.opened({ maxAttempts: 4 });
      const effect = randomUUID();
      const first = await c.authorized(operationId, 'k1');
      assert.deepEqual(await c.settle(first, charged('0.0000501', effect)), {
        kind: 'settled',
        warnings: [],
      });
      const second = await c.authorized(operationId, 'k2');
      assert.deepEqual(await c.settle(second, charged('0.0002', null)), {
        kind: 'settled',
        warnings: ['overrun'],
      });
      const third = await c.authorized(operationId, 'k3');
      const estimate = charged('0', null, { basis: 'estimated' });
      assert.equal((await c.settle(third, estimate)).kind, 'settled');
      await c.authorized(operationId, 'k4');
      const view = await c.read(operationId);
      assert.ok(view);
      assert.deepEqual(
        {
          usd: view.settledUsd,
          settled: view.settledMicrousd,
          reserved: view.reservedMicrousd,
          unreserved: view.unreservedMicrousd,
          held: view.heldMicrousd,
          attempts: view.attempts.map((a): unknown[] => [
            a.attemptKey,
            a.state,
            a.costUsd,
            a.costMicrousd,
            a.costBasis,
            a.effectId,
            a.settledBy,
          ]),
        },
        {
          usd: '0.0002501',
          settled: 251n,
          reserved: 100n,
          unreserved: 1_149n,
          held: 1_249n,
          attempts: [
            ['k1', 'settled', '0.0000501', 51n, 'reported', effect, 'runtime'],
            ['k2', 'settled', '0.0002', 200n, 'reported', null, 'runtime'],
            ['k3', 'settled', '0', 0n, 'estimated', null, 'runtime'],
            ['k4', 'authorized', null, null, null, null, null],
          ],
        },
      );
    });

    it('USG-24 USG-56 USG-72 an early identity is kept for the attempt, changes no money, and one another attempt holds is not taken', async () => {
      const c = await start();
      const operationId = await c.opened();
      const attemptId = await c.authorized(operationId, 'k1');
      const effect = randomUUID();
      for (const id of [randomUUID(), effect, effect]) {
        assert.deepEqual(await c.recordEffect(attemptId, id), {
          kind: 'recorded',
        });
      }
      assert.deepEqual(await c.clearanceOf(operationId, 'k1'), {
        kind: 'pending',
        attemptId,
        state: 'authorized',
        amountMicrousd: 100n,
        settlement: null,
      });
      const next = await c.authorized(operationId, 'k2');
      assert.deepEqual(await c.recordEffect(next, effect), {
        kind: 'claimed',
      });
      const view = await c.read(operationId);
      assert.deepEqual(
        [view?.reservedMicrousd, view?.attempts.map((a) => a.effectId)],
        [200n, [effect, null]],
      );
      assert.deepEqual(await c.settle(attemptId, charged('0.0001', null)), {
        kind: 'settled',
        warnings: [],
      });
      assert.deepEqual(await c.clearanceOf(operationId, 'k1'), {
        kind: 'clear',
        attemptId,
        state: 'settled',
        amountMicrousd: 100n,
        settlement: { costMicrousd: 100n, effectId: effect },
      });
      assert.deepEqual(
        await c.recordEffect(attemptId, randomUUID()),
        refused('not_authorized'),
      );
      assert.deepEqual(
        await c.recordEffect(randomUUID(), effect),
        refused('attempt_missing'),
      );
      assert.deepEqual(
        await c.recordEffect(next, ''),
        refused('invalid_input'),
      );
    });

    it('USG-22 USG-28 USG-72 only an authorized attempt settles, and a cost of zero is a cost', async () => {
      const c = await start();
      const operationId = await c.opened();
      const attemptId = await c.reserved(operationId, 'k1');
      assert.deepEqual(
        await c.settle(attemptId, charged('0', null)),
        refused('not_authorized'),
      );
      assert.deepEqual(
        await c.settle(randomUUID(), charged('0', null)),
        refused('attempt_missing'),
      );
      await c.authorize(attemptId);
      assert.deepEqual(await c.settle(attemptId, charged('0', null)), {
        kind: 'settled',
        warnings: [],
      });
      assert.equal((await c.read(operationId))?.settledUsd, '0');
    });

    it('USG-26 USG-27 USG-72 a reported cost is kept and another one ignored, and it corrects an estimate', async () => {
      const c = await start();
      const operationId = await c.opened();
      const effect = randomUUID();
      const reported = await c.authorized(operationId, 'k1');
      await c.settle(reported, charged('0.0001', effect));
      const kept = { kind: 'settled', warnings: [] };
      assert.deepEqual(
        await c.settle(reported, charged('0.00010', effect)),
        kept,
      );
      assert.deepEqual(
        await c.settle(
          reported,
          charged('0.00002', effect, { basis: 'estimated' }),
        ),
        kept,
      );
      assert.deepEqual(await c.settle(reported, charged('0.00002', effect)), {
        kind: 'settled',
        warnings: ['report_ignored'],
      });
      const estimated = await c.authorized(operationId, 'k2');
      assert.deepEqual(
        await c.settle(
          estimated,
          charged('0.0001', effect, { basis: 'estimated' }),
        ),
        { kind: 'settled', warnings: ['effect_claimed'] },
      );
      const own = randomUUID();
      assert.deepEqual(
        await c.settle(estimated, charged('0.00003', own)),
        kept,
      );
      const attempts = (await c.read(operationId))?.attempts;
      assert.deepEqual(
        attempts?.map((a) => [a.costUsd, a.effectId]),
        [
          ['0.0001', effect],
          ['0.00003', own],
        ],
      );
      assert.equal((await c.read(operationId))?.settledMicrousd, 130n);
      // It is the attempt's one correction: the record's figure has nothing left to change.
      assert.deepEqual(await c.correct(estimated, '0.00003'), {
        kind: 'existing',
      });
      assert.deepEqual(await c.claim([estimated]), []);
    });
  });

  describe('reconciling an estimate', () => {
    it('USG-68 USG-73 USG-72 an estimate with an identity is due at once, and a claim keeps it from the next', async () => {
      const c = await start();
      const operationId = await c.opened();
      const { attemptId, effectId } = await c.estimated(operationId, 'k1');
      const unnamed = await c.authorized(operationId, 'k2');
      await c.settle(unnamed, charged('0.00008', null, { basis: 'estimated' }));
      const reported = await c.authorized(operationId, 'k3');
      await c.settle(reported, charged('0.00008', randomUUID()));
      const all = [attemptId, unnamed, reported];
      assert.deepEqual(await c.claim(all, 100, 60, IMAGE.provider), []);
      const claimed = await c.claim(all);
      assert.ok(Array.isArray(claimed));
      const [due] = claimed;
      assert.ok(due && Number.isFinite(Date.parse(due.endedAt)));
      assert.deepEqual(claimed, [
        {
          ...{ attemptId, effectId, ...ROUTE, host: null },
          ...{ amountMicrousd: 100n, endedAt: due.endedAt },
        },
      ]);
      assert.deepEqual(await c.claim(all), []);
      assert.equal((await c.read(operationId))?.settledMicrousd, 240n);
    });

    it('USG-74 USG-72 a correction moves the cost up or down once, and gives an open operation its room', async () => {
      const c = await start();
      const operationId = await c.opened();
      const down = await c.estimated(operationId, 'k1');
      const up = await c.estimated(operationId, 'k2');
      const moneyOf = async () => {
        const view = await c.read(operationId);
        return [view?.settledUsd, view?.settledMicrousd, view?.heldMicrousd];
      };
      assert.deepEqual(await moneyOf(), ['0.00016', 160n, 1_340n]);
      assert.deepEqual(await c.correct(down.attemptId, '0.0000301'), {
        kind: 'corrected',
        costMicrousd: 31n,
        deltaMicrousd: -49n,
      });
      assert.deepEqual(await moneyOf(), ['0.0001101', 111n, 1_389n]);
      // Above the 100 reserved: booked in full.
      assert.deepEqual(
        await c.correct(up.attemptId, '0.00025', { input_tokens: 9 }),
        { kind: 'corrected', costMicrousd: 250n, deltaMicrousd: 170n },
      );
      const after = ['0.0002801', 281n, 1_219n];
      assert.deepEqual(await moneyOf(), after);
      assert.deepEqual(await c.correct(up.attemptId, '0.000250'), {
        kind: 'existing',
      });
      assert.deepEqual(await c.correct(up.attemptId, '0.0001'), {
        kind: 'conflict',
      });
      assert.deepEqual(await moneyOf(), after);
      const attempts = (await c.read(operationId))?.attempts;
      assert.deepEqual(
        attempts?.map((a) => [a.costMicrousd, a.effectId, a.measurements]),
        [
          [31n, down.effectId, { input_tokens: 7 }],
          [250n, up.effectId, { input_tokens: 9 }],
        ],
      );
      assert.deepEqual(await c.readDeliverability(operationId), {
        kind: 'clear',
      });
      assert.deepEqual(await c.claim([down.attemptId, up.attemptId]), []);
    });

    it('USG-74 USG-27 USG-72 a closed operation is corrected under a freeze, and the repeated estimate stays without effect', async () => {
      const c = await start();
      const operationId = await c.opened();
      const { attemptId, effectId } = await c.estimated(operationId, 'k1');
      await c.close(operationId, 'delivered');
      await c.subject.setFrozen(c.accountId, true);
      assert.equal((await c.correct(attemptId, '0.00012')).kind, 'corrected');
      await c.subject.setFrozen(c.accountId, false);
      assert.deepEqual(
        await c.settle(
          attemptId,
          charged('0.00008', effectId, { basis: 'estimated' }),
        ),
        { kind: 'settled', warnings: [] },
      );
      const view = await c.read(operationId);
      assert.deepEqual([view?.settledMicrousd, view?.heldMicrousd], [120n, 0n]);
    });

    it('USG-75 USG-74 USG-72 a read is postponed until it ends, and a late reported cost still corrects', async () => {
      const c = await start();
      const operationId = await c.opened();
      const { attemptId } = await c.estimated(operationId, 'k1');
      const postponed = await c.postpone(attemptId);
      assert.ok(postponed.kind === 'postponed', postponed.kind);
      assert.ok(Number.isFinite(Date.parse(postponed.readAfter)));
      assert.deepEqual(await c.postpone(attemptId, true), { kind: 'ended' });
      assert.deepEqual(await c.claim([attemptId]), []);
      assert.deepEqual(await c.postpone(attemptId), { kind: 'ended' });
      assert.equal((await c.correct(attemptId, '0.00001')).kind, 'corrected');
    });

    it('USG-46 USG-73 USG-74 USG-75 USG-72 what is missing, not settled or out of bounds is refused', async () => {
      const c = await start();
      const held = await c.authorized(await c.opened(), 'k1');
      assert.deepEqual(await c.correct(held, '0'), refused('not_settled'));
      assert.deepEqual(await c.postpone(held), refused('not_settled'));
      const missing = refused('attempt_missing');
      assert.deepEqual(await c.correct(randomUUID(), '0'), missing);
      assert.deepEqual(await c.postpone(randomUUID()), missing);
      const invalid = refused('invalid_input');
      assert.deepEqual(await c.correct(held, '-1'), invalid);
      assert.deepEqual(await c.postpone('not an id'), invalid);
      for (const [limit, seconds] of [
        [0, 60],
        [101, 60],
        [1, 0],
        [1, 3_601],
      ] as const) {
        assert.deepEqual(await c.claim([], limit, seconds), invalid);
      }
    });
  });

  describe('closing and reading', () => {
    it('USG-15 USG-33 USG-58 USG-72 an operation closes once under its execution, releasing what was only reserved', async () => {
      const c = await start();
      const operationId = await c.opened();
      await c.reserved(operationId, 'k1');
      await c.authorized(operationId, 'k2');
      assert.deepEqual(await c.readDeliverability(operationId), {
        kind: 'blocked',
        reasons: ['attempt_reserved', 'attempt_authorized'],
      });
      assert.deepEqual(
        await c.close(operationId, 'failed', null),
        refused('execution_mismatch'),
      );
      assert.deepEqual(await c.close(operationId, 'failed'), {
        kind: 'closed',
      });
      assert.deepEqual(await c.close(operationId, 'failed'), {
        kind: 'closed',
      });
      assert.deepEqual(await c.close(operationId, 'delivered'), {
        kind: 'conflict',
      });
      const view = await c.read(operationId);
      assert.deepEqual(
        view?.attempts.map((a) => a.state),
        ['released', 'authorized'],
      );
      assert.deepEqual(
        [view.outcome, view.unreservedMicrousd, view.heldMicrousd],
        ['failed', 0n, 100n],
      );
      assert.deepEqual(await c.readDeliverability(operationId), {
        kind: 'closed',
      });
      const unbound = await c.opened({ bound: false });
      assert.deepEqual(
        await c.close(unbound, 'failed'),
        refused('execution_mismatch'),
      );
      assert.deepEqual(await c.close(unbound, 'failed', null), {
        kind: 'closed',
      });
    });

    it('USG-35 USG-72 an operation is read by its id and by its task key alike', async () => {
      const c = await start();
      const taskKey = randomUUID();
      await c.opened();
      const operationId = await c.opened({ taskKey });
      const { db, usage } = c.subject;
      const byKey = await usage.reports.findOperation(db, { taskKey });
      assert.equal(byKey?.operationId, operationId);
      assert.deepEqual(byKey, await c.read(operationId));
    });

    it('USG-56 USG-58 USG-72 what is not there is absent, and an operation with nothing open is clear', async () => {
      const c = await start();
      const operationId = await c.opened();
      assert.deepEqual(await c.readDeliverability(operationId), {
        kind: 'clear',
      });
      assert.deepEqual(await c.readDeliverability(randomUUID()), {
        kind: 'absent',
      });
      await c.reserved(operationId, 'k1');
      await c.bind(await c.opened({ bound: false }), 'other');
      for (const [key, binding] of [
        ['k1', 'other'],
        ['k2', EXECUTION],
      ] as const) {
        assert.deepEqual(await c.clearanceOf(operationId, key, binding), {
          kind: 'absent',
        });
      }
      assert.equal(await c.read(randomUUID()), undefined);
    });

    it('USG-44 USG-72 a body that throws leaves nothing, and its error reaches the caller', async () => {
      const c = await start();
      const operationId = await c.opened();
      const error = new Error('the caller failed');
      const { usage, db } = c.subject;
      await assert.rejects(
        usage.finance.financeTransaction(db, async (tx, fin) => {
          await usage.attempts.reserveAttempt(tx, fin, {
            operationId,
            execution: EXECUTION,
            attemptKey: 'k1',
            ...ROUTE,
            amountMicrousd: 100n,
          });
          throw error;
        }),
        (thrown) => thrown === error,
      );
      assert.deepEqual((await c.read(operationId))?.attempts, []);
    });

    it('USG-45 USG-72 an operation called outside its transaction throws', async () => {
      const c = await start();
      const { usage } = c.subject;
      const handles = await c.run((tx, fin) => Promise.resolve({ tx, fin }));
      await assert.rejects(
        usage.accounts.lockPayer(handles.tx, handles.fin, c.payer.userId),
        /outside its financeTransaction/,
      );
    });
  });
}
