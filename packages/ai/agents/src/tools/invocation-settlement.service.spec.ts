// Specification of InvocationSettlementService: settling an invocation into one outcome (AGT-49 to
// AGT-57, AGT-76).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { applied, none } from '../../test/fixtures/invocation.js';
import { InvocationSettlementService } from './invocation-settlement.service.js';
import { LocalToolRefusal } from './invocation.errors.js';
import type { ObserveEffect, SettleInput } from './invocation.types.js';

const service = new InvocationSettlementService();

type Body = (observe: ObserveEffect) => unknown;
/** Settles `body` as one operation whose output passes. */
function operate(
  body: Body,
  {
    kind = 'write',
    signal = new AbortController().signal,
    effectKey = 'turn-1:e0',
    project = (value) => ({ ok: true, output: String(value) }),
  }: Readonly<{
    kind?: 'read' | 'write';
    signal?: AbortSignal;
    effectKey?: string;
    project?: SettleInput['project'];
  }> = {},
) {
  return service.settle({
    isWrite: kind === 'write',
    signal,
    effectKey,
    run: (observe) =>
      new Promise((resolve) => {
        resolve(body(observe));
      }),
    project,
  });
}
const refusesAs = (
  refusal: 'recoverable' | 'denied' | 'failed',
  code: string,
  fact?: (observe: ObserveEffect) => void,
  kind: 'read' | 'write' = 'write',
) =>
  operate(
    (observe) => {
      fact?.(observe);
      throw new LocalToolRefusal(refusal, code);
    },
    { kind },
  );

test('AGT-50 an applied report is never replaced, and an unresolved one never becomes no effect', async () => {
  const kept = await operate((observe) => {
    applied(observe);
    none(observe);
    observe({ kind: 'unresolved' });
    return 'x';
  });
  assert.deepEqual(kept.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  assert.equal(kept.outcome.kind, 'ok');
  const unresolved = await operate((observe) => {
    observe({ kind: 'unresolved', recoveryRef: 'held-1' });
    none(observe);
    return 'x';
  });
  assert.deepEqual(unresolved.outcome, {
    kind: 'unknown',
    recoveryRef: 'held-1',
  });
});

test('AGT-51 AGT-136 a read has no effect unless reported; a write without a report is unknown', async () => {
  const read = await operate(() => 'x', { kind: 'read' });
  assert.deepEqual(read.outcome, { kind: 'ok', output: 'x' });
  const unknown = { kind: 'unknown', recoveryRef: 'turn-1:e0' };
  assert.deepEqual((await operate(() => 'x')).outcome, unknown);
  assert.deepEqual((await refusesAs('recoverable', 'stale')).outcome, unknown);
});

test('AGT-52 the effect is fixed before the output is checked', async () => {
  const project = (): { ok: false } => ({ ok: false });
  assert.deepEqual(
    (await operate(() => 'x', { kind: 'read', project })).outcome,
    { kind: 'failed', code: 'projection-failed', effect: 'none' },
  );
  assert.deepEqual(
    (await operate((observe) => (applied(observe), 'x'), { project })).outcome,
    { kind: 'failed', code: 'projection-failed', effect: 'applied' },
  );
  assert.equal((await operate(() => 'x', { project })).outcome.kind, 'unknown');
});

test('AGT-53 AGT-137 AGT-138 a refusal counts only with a known no effect; other errors fail with the known effect', async () => {
  assert.deepEqual((await refusesAs('recoverable', 'stale', none)).outcome, {
    kind: 'recoverable',
    code: 'stale',
  });
  assert.deepEqual((await refusesAs('denied', 'not-yours', none)).outcome, {
    kind: 'denied',
    code: 'not-yours',
    effect: 'none',
  });
  assert.deepEqual((await refusesAs('failed', 'corrupt', none)).outcome, {
    kind: 'failed',
    code: 'corrupt',
    effect: 'none',
  });
  assert.deepEqual((await refusesAs('recoverable', 'stale', applied)).outcome, {
    kind: 'failed',
    code: 'operation-refused-after-effect',
    effect: 'applied',
  });
  const boom = (fact?: (observe: ObserveEffect) => void) =>
    operate((observe) => {
      fact?.(observe);
      throw new Error('boom');
    });
  for (const [fact, effect] of [
    [none, 'none'],
    [applied, 'applied'],
  ] as const) {
    assert.deepEqual((await boom(fact)).outcome, {
      kind: 'failed',
      code: 'operation-error',
      effect,
    });
  }
  assert.equal((await boom()).outcome.kind, 'unknown');
});

test('AGT-138 only a denied LocalToolRefusal is an authority refusal', async () => {
  for (const name of [
    'PermissionError',
    'AuthorityDenied',
    'LocalToolRefusal',
  ]) {
    const error = Object.assign(new Error('nope'), {
      name,
      refusal: 'denied',
      code: 'authority-denied',
    });
    const result = await operate((observe) => {
      none(observe);
      throw error;
    });
    assert.deepEqual(
      result.outcome,
      { kind: 'failed', code: 'operation-error', effect: 'none' },
      name,
    );
  }
});

test('AGT-55 an abort during the operation is cancelled with the known effect, or unknown, and drops the output', async () => {
  const abortingWith = async (
    kind: 'read' | 'write',
    fact?: (observe: ObserveEffect) => void,
  ) => {
    const controller = new AbortController();
    const result = await operate(
      (observe) => {
        fact?.(observe);
        controller.abort();
        return 'late';
      },
      { kind, signal: controller.signal },
    );
    return result.outcome;
  };
  assert.deepEqual(await abortingWith('write', applied), {
    kind: 'cancelled',
    effect: 'applied',
  });
  assert.deepEqual(await abortingWith('write', none), {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual(await abortingWith('read'), {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual(await abortingWith('write'), {
    kind: 'unknown',
    recoveryRef: 'turn-1:e0',
  });
});

test('AGT-56 an unknown outcome carries the operation’s recovery reference, else the effect key', async () => {
  const lost = async (recoveryRef: string | undefined, effectKey: string) => {
    const result = await operate(
      (observe) => {
        observe(
          recoveryRef === undefined
            ? { kind: 'unresolved' }
            : { kind: 'unresolved', recoveryRef },
        );
        throw new Error('lost ack');
      },
      { effectKey },
    );
    return result.outcome;
  };
  assert.deepEqual(await lost('held-1', 'turn-1:e0'), {
    kind: 'unknown',
    recoveryRef: 'held-1',
  });
  assert.deepEqual(await lost(undefined, 'turn-2:e3'), {
    kind: 'unknown',
    recoveryRef: 'turn-2:e3',
  });
});

test('AGT-57 the reported effect is kept apart from the model-visible outcome', async () => {
  const result = await operate((observe) => {
    applied(observe);
    return 'n1';
  });
  assert.deepEqual(result.outcome, { kind: 'ok', output: 'n1' });
  assert.deepEqual(result.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  assert.ok(!JSON.stringify(result.outcome).includes('receipt-1'));
  const silent = await operate(() => 'x', { kind: 'read' });
  assert.deepEqual(silent.disposition, { kind: 'none-observed' });
});

test('AGT-76 settle classifies an operation and output check the caller supplies', async () => {
  const settle = (over: Partial<SettleInput>) =>
    service.settle({
      isWrite: true,
      signal: new AbortController().signal,
      effectKey: 'turn-1:e5',
      run: () => Promise.resolve({ id: 'x' }),
      project: () => ({ ok: true, output: { id: 'x' } }),
      ...over,
    });
  assert.deepEqual(
    (
      await settle({
        run: (observe) => {
          applied(observe);
          return Promise.resolve({ id: 'x' });
        },
      })
    ).outcome,
    { kind: 'ok', output: { id: 'x' } },
  );
  assert.deepEqual((await settle({})).outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e5',
  });
  assert.deepEqual(
    (await settle({ isWrite: false, project: () => ({ ok: false }) })).outcome,
    { kind: 'failed', code: 'projection-failed', effect: 'none' },
  );
  assert.deepEqual(
    (
      await settle({
        run: (observe) => {
          none(observe);
          return Promise.reject(new LocalToolRefusal('recoverable', 'busy'));
        },
      })
    ).outcome,
    { kind: 'recoverable', code: 'busy' },
  );
});

test('AGT-159 what an operation threw is held beside an operation error, and the model sees none of it', async () => {
  const thrown = new TypeError('the secret page');
  for (const fact of [none, applied]) {
    const settled = await operate((observe) => {
      fact(observe);
      throw thrown;
    });
    assert.equal(settled.cause, thrown);
    assert.ok(!JSON.stringify(settled.outcome).includes('secret'));
  }
  const refused = await refusesAs('recoverable', 'stale', none);
  assert.equal(refused.cause, undefined);
});
