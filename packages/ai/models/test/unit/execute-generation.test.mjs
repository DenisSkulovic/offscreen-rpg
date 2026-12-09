import assert from 'node:assert/strict';
import test from 'node:test';

import { executeGeneration } from '../../dist/execution/execute-generation.js';
import { createPreviewHandoff } from '../../dist/execution/preview-handoff.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const NOT_SENT = { kind: 'not-sent', acknowledged: true };
const COMPAT = { kind: 'settled-compatible', acknowledged: true };
const base = { cleanup: 'confirmed', quantity: 1 };
const candidate = (value = 'ok') => ({ kind: 'candidate', value, ...base });
const result = (kind, extra = {}) => ({ kind, ...base, ...extra });

/** Fake clock: nothing elapses unless the test advances or jumps it. */
function makeClock(start = 1_000_000) {
  let now = start;
  const timers = [];
  const sleeps = [];
  return {
    start,
    sleeps,
    wallNow: () => now,
    monoNow: () => now,
    sleep(ms, signal) {
      sleeps.push(ms);
      return new Promise((resolve) => {
        if (signal.aborted) return resolve(false);
        const timer = { at: now + ms, fire: () => resolve(true) };
        timers.push(timer);
        signal.addEventListener(
          'abort',
          () => {
            const index = timers.indexOf(timer);
            if (index >= 0) timers.splice(index, 1);
            resolve(false);
          },
          { once: true },
        );
      });
    },
    jump(ms) {
      now += ms;
    },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        await tick();
        const due = timers
          .filter((t) => t.at <= target)
          .sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        timers.splice(timers.indexOf(due), 1);
        now = Math.max(now, due.at);
        due.fire();
      }
      now = target;
      await tick();
    },
  };
}

function policyFor(clock, overrides = {}) {
  return {
    deadlineAt: clock.start + 10_000,
    marginMs: 100,
    attemptCapMs: 5_000,
    maxLogicalAttempts: 3,
    maxPhysicalOrdinals: 3,
    quantityCeiling: 100,
    quantityPerAttempt: 10,
    backoffBaseMs: 100,
    backoffMaxMs: 1_000,
    maxRetryAfterMs: 60_000,
    cleanupMs: 2_000,
    maxPreviewCount: 10,
    maxPreviewBytes: 1_024,
    ...overrides,
  };
}

/** Fixture port set. `script.results[i]` / `script.settle[i]` / `script.close[i]` drive the i-th call. */
function makePorts(clock, script = {}) {
  const calls = [];
  const generated = [];
  const ports = {
    calls,
    generated,
    clock,
    random: () => 0.5,
    async openTask() {
      calls.push('open');
      return script.open ?? { kind: 'opened', operationId: 'op-1' };
    },
    async inspectTask() {
      calls.push('inspect');
      return 'running';
    },
    async reserveAttempt(attempt) {
      calls.push(`reserve:${attempt.physicalOrdinal}`);
      await script.onReserve?.(attempt);
      return script.reserve?.[attempt.logicalOrdinal - 1] ?? 'reserved';
    },
    async authorizeDispatch(attempt) {
      calls.push(`authorize:${attempt.physicalOrdinal}`);
      await script.onAuthorize?.(attempt);
      return script.authorize?.[attempt.logicalOrdinal - 1] ?? 'authorized';
    },
    async generateOne(input) {
      calls.push(`generate:${input.attempt.physicalOrdinal}`);
      generated.push(input);
      const step =
        script.results?.[input.attempt.logicalOrdinal - 1] ?? candidate();
      return typeof step === 'function' ? step(input) : step;
    },
    async settleAttempt(attempt, attemptResult) {
      calls.push(`settle:${attempt.logicalOrdinal}`);
      const scripted = script.settle?.[attempt.logicalOrdinal - 1];
      if (scripted instanceof Error) throw scripted;
      return (
        scripted ?? (attemptResult.kind === 'transient' ? NOT_SENT : COMPAT)
      );
    },
    async closeTask(reason) {
      calls.push(`close:${reason}`);
      const index = calls.filter((c) => c.startsWith('close:')).length - 1;
      await script.onClose?.();
      return script.close?.[index] ?? 'closed';
    },
    ...(script.preview === undefined ? {} : { preview: script.preview }),
    validateSemantics: script.validate,
  };
  return ports;
}

const run = (
  clock,
  ports,
  overrides,
  signal = new AbortController().signal,
  taskId = 'task-1',
) => executeGeneration(taskId, policyFor(clock, overrides), ports, signal);
const count = (calls, prefix) =>
  calls.filter((c) => c.startsWith(prefix)).length;

test('accepts one normal result with ordered owner calls and one closure', async () => {
  const clock = makeClock();
  const ports = makePorts(clock);
  const outcome = await run(clock, ports);
  assert.equal(outcome.kind, 'accepted');
  assert.equal(outcome.candidate, 'ok');
  assert.equal(outcome.logicalAttemptId, 'task-1#1');
  assert.equal(outcome.operationId, 'op-1');
  assert.deepEqual(ports.calls, [
    'open',
    'reserve:1',
    'authorize:1',
    'generate:1',
    'settle:1',
    'close:accepted',
  ]);
});

test('absolute deadline covers admission, validation, wait and close', async () => {
  const cases = [
    {
      name: 'admission',
      script: (clock) => ({ onReserve: () => clock.jump(9_950) }),
      reason: 'deadline',
      calls: ['open', 'reserve:1', 'close:deadline'],
    },
    {
      name: 'validation',
      script: (clock) => ({
        validate: () => (clock.jump(10_000), { valid: true }),
      }),
      reason: 'deadline',
      calls: [
        'open',
        'reserve:1',
        'authorize:1',
        'generate:1',
        'settle:1',
        'close:accepted',
      ],
    },
    {
      name: 'close',
      script: (clock) => ({ onClose: () => clock.jump(10_000) }),
      reason: 'deadline',
      calls: [
        'open',
        'reserve:1',
        'authorize:1',
        'generate:1',
        'settle:1',
        'close:accepted',
      ],
    },
  ];
  for (const row of cases) {
    const clock = makeClock();
    const ports = makePorts(clock, row.script(clock));
    const outcome = await run(clock, ports);
    assert.equal(outcome.kind, 'terminal', row.name);
    assert.equal(outcome.reason, row.reason, row.name);
    assert.deepEqual(ports.calls, row.calls, row.name);
  }
  // wait: a backoff that consumes the remaining time never starts another round.
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [result('transient'), candidate()],
    settle: [COMPAT, COMPAT],
  });
  const pending = run(clock, ports, {
    deadlineAt: clock.start + 1_000,
    backoffBaseMs: 900,
    backoffMaxMs: 900,
  });
  await tick();
  clock.jump(5_000); // the wake-up is late: the wait consumed the whole remaining time
  await clock.advance(0);
  const outcome = await pending;
  assert.equal(outcome.reason, 'deadline');
  assert.equal(count(ports.calls, 'reserve'), 1);
});

test('caps are independent, never reset and ordinals only increase', async () => {
  const cases = [
    {
      name: 'physical',
      overrides: { maxLogicalAttempts: 5, maxPhysicalOrdinals: 2 },
      reserves: 2,
      code: 'bad',
    },
    {
      name: 'logical',
      overrides: { maxLogicalAttempts: 2, maxPhysicalOrdinals: 5 },
      reserves: 2,
      code: 'bad',
    },
    {
      name: 'quantity',
      overrides: { quantityCeiling: 25, quantityPerAttempt: 10 },
      reserves: 2,
      code: 'bad',
    },
  ];
  for (const row of cases) {
    const clock = makeClock();
    const invalid = result('invalid', { code: 'bad', quantity: 12 });
    const ports = makePorts(clock, {
      results: [invalid, invalid, invalid, invalid],
    });
    const outcome = await run(clock, ports, row.overrides);
    assert.equal(outcome.reason, 'rejected', row.name);
    assert.equal(outcome.code, row.code, row.name);
    const ordinals = ports.calls
      .filter((c) => c.startsWith('reserve:'))
      .map((c) => Number(c.split(':')[1]));
    assert.equal(ordinals.length, row.reserves, row.name);
    assert.deepEqual(
      ordinals,
      [...ordinals].sort((a, b) => a - b),
      row.name,
    );
    assert.equal(new Set(ordinals).size, ordinals.length, row.name);
  }
  // a settled-compatible transient retry consumes both counters like any other attempt
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [result('transient'), result('transient'), result('transient')],
    settle: [COMPAT, COMPAT, COMPAT],
  });
  const pending = run(clock, ports, { maxLogicalAttempts: 2 });
  await clock.advance(5_000);
  const outcome = await pending;
  assert.equal(outcome.reason, 'limit');
  assert.equal(outcome.code, 'logical-cap');
  assert.equal(count(ports.calls, 'generate'), 2);
});

test('retry hint is a minimum, implausible hints are ignored, a hint beyond remaining time refuses', async () => {
  let clock = makeClock();
  let ports = makePorts(clock, {
    results: [result('transient', { retryAfterMs: 3_000 }), candidate()],
    settle: [COMPAT, COMPAT],
  });
  let pending = run(clock, ports);
  await clock.advance(10);
  assert.equal(count(ports.calls, 'reserve'), 1, 'still waiting for the hint');
  await clock.advance(3_000);
  assert.equal((await pending).kind, 'accepted');
  assert.ok(
    clock.sleeps.some((ms) => ms >= 3_000),
    'wait never shorter than the valid hint',
  );

  clock = makeClock();
  ports = makePorts(clock, {
    results: [result('transient', { retryAfterMs: 9_999_999 }), candidate()],
    settle: [COMPAT, COMPAT],
  });
  pending = run(clock, ports);
  await clock.advance(1_000);
  assert.equal(
    (await pending).kind,
    'accepted',
    'implausible advice is ignored, not shortened to fit',
  );

  clock = makeClock();
  ports = makePorts(clock, {
    results: [result('transient', { retryAfterMs: 30_000 }), candidate()],
    settle: [COMPAT, COMPAT],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.reason, 'deadline');
  assert.equal(outcome.code, 'retry-after-exceeds-remaining');
  assert.equal(count(ports.calls, 'reserve'), 1);
  assert.equal(count(ports.calls, 'close:'), 1);
});

test('owner cancellation stops after the attempt, settles and closes once; pre-open abort touches nothing', async () => {
  const clock = makeClock();
  const controller = new AbortController();
  const ports = makePorts(clock, {
    results: [
      async () => {
        controller.abort();
        return candidate();
      },
    ],
  });
  const outcome = await run(clock, ports, {}, controller.signal);
  assert.equal(outcome.reason, 'cancelled');
  assert.deepEqual(ports.calls, [
    'open',
    'reserve:1',
    'authorize:1',
    'generate:1',
    'settle:1',
    'close:cancelled',
  ]);

  const aborted = new AbortController();
  aborted.abort();
  const idle = makePorts(clock);
  const refused = await run(clock, idle, {}, aborted.signal);
  assert.equal(refused.kind, 'observation-only');
  assert.deepEqual(idle.calls, []);
});

test('stale success after the deadline is settled but never accepted', async () => {
  const clock = makeClock();
  let release;
  const late = new Promise((resolve) => (release = resolve));
  const ports = makePorts(clock, { results: [() => late] });
  const pending = run(clock, ports, { attemptCapMs: 20_000 });
  await clock.advance(9_900);
  release(candidate('too-late'));
  await clock.advance(10);
  const outcome = await pending;
  assert.equal(outcome.kind, 'terminal');
  assert.equal(outcome.reason, 'deadline');
  assert.equal(outcome.financial.kind, 'settled-compatible');
  assert.equal(count(ports.calls, 'settle'), 1);
  assert.equal(ports.generated[0].signal.aborted, true);
  assert.equal(count(ports.calls, 'close:'), 1);
});

test('invalid but charged result permits one regeneration with the fixed correction code', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [result('invalid', { code: 'bad-shape' }), candidate('fixed')],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.kind, 'accepted');
  assert.equal(outcome.candidate, 'fixed');
  assert.equal(outcome.logicalAttemptId, 'task-1#2');
  assert.equal(ports.generated[0].correction, undefined);
  assert.equal(ports.generated[1].correction, 'bad-shape');
  assert.equal(count(ports.calls, 'close:'), 1);

  // semantic rejection regenerates the same way; exhaustion is a rejection with the stable code
  const semantic = makePorts(makeClock(), {
    validate: () => ({ valid: false, code: 'wrong-tree' }),
  });
  const rejected = await run(semantic.clock, semantic, {
    maxLogicalAttempts: 2,
  });
  assert.equal(rejected.reason, 'rejected');
  assert.equal(rejected.code, 'wrong-tree');
  assert.equal(count(semantic.calls, 'generate'), 2);
});

test('regeneration stops on a denied next reservation and on non-compatible disposition', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [result('invalid', { code: 'bad' })],
    reserve: ['reserved', 'denied'],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.reason, 'denied');
  assert.equal(outcome.financial.kind, 'settled-compatible');
  assert.equal(count(ports.calls, 'generate'), 1);
  assert.equal(count(ports.calls, 'close:denied'), 1);
});

test('pre-reserve no-send differs from post-commit unresolved effect', async () => {
  const clock = makeClock();
  const early = makePorts(clock, { open: { kind: 'opened' } });
  const expired = await run(clock, early, { deadlineAt: clock.start + 50 });
  assert.equal(expired.reason, 'deadline');
  assert.deepEqual(expired.financial, NOT_SENT);
  assert.equal(count(early.calls, 'reserve'), 0);

  const rows = [
    {
      name: 'authorization unknown',
      script: { authorize: ['unknown'] },
      generates: 0,
      code: 'authorization-unknown',
    },
    {
      name: 'reserve unknown',
      script: { reserve: ['unknown'] },
      generates: 0,
      code: 'reserve-unknown',
    },
    {
      name: 'dispatch threw',
      script: {
        results: [
          () => {
            throw new Error('socket');
          },
        ],
        settle: [{ kind: 'unresolved', reason: 'possibly-dispatched' }],
      },
      generates: 1,
      code: 'possibly-dispatched',
    },
  ];
  for (const row of rows) {
    const ports = makePorts(clock, row.script);
    const outcome = await run(clock, ports);
    assert.equal(outcome.reason, 'unresolved-effect', row.name);
    assert.equal(outcome.code, row.code, row.name);
    assert.equal(outcome.financial.kind, 'unresolved', row.name);
    assert.equal(count(ports.calls, 'generate'), row.generates, row.name);
    assert.equal(count(ports.calls, 'reserve'), 1, `${row.name}: no resend`);
    assert.equal(count(ports.calls, 'close:'), 1, row.name);
  }
});

test('settled-held and unknown settlement acknowledgement never accept or regenerate', async () => {
  const clock = makeClock();
  const held = makePorts(clock, {
    settle: [{ kind: 'settled-held', reason: 'missing-metering' }],
  });
  const heldOutcome = await run(clock, held);
  assert.equal(heldOutcome.reason, 'settled-held');
  assert.equal(count(held.calls, 'generate'), 1);

  for (const settle of [{ kind: 'ack-unknown' }, new Error('lost ack')]) {
    const ports = makePorts(clock, { settle: [settle] });
    const outcome = await run(clock, ports);
    assert.equal(outcome.reason, 'settlement-unconfirmed');
    assert.equal(outcome.financial.kind, 'unresolved');
    assert.equal(count(ports.calls, 'reserve'), 1);
  }

  const lost = makePorts(clock, { results: [result('unavailable')] });
  assert.equal((await run(clock, lost)).reason, 'result-unavailable');
  assert.equal(count(lost.calls, 'generate'), 1);
});

test('close acknowledgement: retry the same closure once, conflict or persistent unknown forbids acceptance', async () => {
  const rows = [
    { close: ['unknown', 'closed'], kind: 'accepted', closes: 2 },
    {
      close: ['unknown', 'unknown'],
      kind: 'terminal',
      code: 'close-unconfirmed',
      closes: 2,
    },
    {
      close: ['conflict'],
      kind: 'terminal',
      code: 'close-conflict',
      closes: 1,
    },
  ];
  for (const row of rows) {
    const clock = makeClock();
    const ports = makePorts(clock, { close: row.close });
    const outcome = await run(clock, ports);
    assert.equal(outcome.kind, row.kind, row.close.join());
    if (row.code !== undefined) assert.equal(outcome.code, row.code);
    assert.equal(count(ports.calls, 'close:accepted'), row.closes);
    assert.equal(count(ports.calls, 'generate'), 1);
  }
});

test('duplicate B at every boundary makes no owner call while A completes with one closure', async () => {
  const boundaries = [
    'before-reserve',
    'after-reserve',
    'after-authorize',
    'during-generate',
  ];
  const opens = [
    { kind: 'existing', operationId: 'op-1' },
    { kind: 'open-conflict' },
    { kind: 'open-unconfirmed' },
  ];
  for (const boundary of boundaries) {
    for (const bOpen of opens) {
      for (const bAborted of [false, true]) {
        const clock = makeClock();
        let reachedResolve;
        const reached = new Promise((resolve) => (reachedResolve = resolve));
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        const hold = (name) => async () => {
          if (name === boundary) {
            reachedResolve();
            await gate;
          }
        };
        const ownerSignal = new AbortController();
        const a = makePorts(clock, {
          onReserve: hold('before-reserve'),
          onAuthorize: hold('after-reserve'),
          results: [
            async () => {
              await hold('after-authorize')();
              await hold('during-generate')();
              return candidate();
            },
          ],
        });
        const pendingA = run(clock, a, {}, ownerSignal.signal);
        await reached;
        const b = makePorts(clock, { open: bOpen });
        const bController = new AbortController();
        if (bAborted) bController.abort();
        const bOutcome = await run(clock, b, {}, bController.signal);
        release();
        const aOutcome = await pendingA;
        const label = `${boundary}/${bOpen.kind}/${bAborted}`;
        assert.equal(bOutcome.kind, 'observation-only', label);
        const allowed = bAborted
          ? []
          : bOpen.kind === 'open-unconfirmed' ||
              bOpen.kind === 'existing' ||
              bOpen.kind === 'open-conflict'
            ? ['open', 'inspect']
            : [];
        assert.deepEqual(b.calls, allowed, label);
        assert.equal(b.generated.length, 0, label);
        assert.equal(aOutcome.kind, 'accepted', label);
        assert.equal(ownerSignal.signal.aborted, false, label);
        assert.equal(count(a.calls, 'reserve'), 1, label);
        assert.equal(count(a.calls, 'generate'), 1, label);
        assert.equal(count(a.calls, 'close:'), 1, label);
      }
    }
  }
});

test('denied open reports no-effect only with affirmative evidence and never closes', async () => {
  const clock = makeClock();
  const exact = makePorts(clock, { open: { kind: 'denied', noEffect: true } });
  const refused = await run(clock, exact);
  assert.equal(refused.reason, 'denied');
  assert.deepEqual(refused.financial, NOT_SENT);
  const vague = makePorts(clock, { open: { kind: 'denied', noEffect: false } });
  assert.equal((await run(clock, vague)).kind, 'observation-only');
  assert.deepEqual([...exact.calls, ...vague.calls], ['open', 'open']);
});

const handoffFor = (clock, publish, extra = {}) =>
  createPreviewHandoff({
    maxChunks: 8,
    maxBytes: 1_024,
    drainMs: 1_000,
    sleep: (ms, signal) => clock.sleep(ms, signal),
    publish,
    ...extra,
  });

test('preview offered: no regeneration after a handoff offer, and the publisher never changes the outcome', async () => {
  const stream = (outcomeKind) => async (input) => {
    assert.equal(await input.emitPreview('append', 'he'), true);
    return outcomeKind === 'invalid'
      ? result('invalid', { code: 'bad' })
      : result('transient');
  };
  const rows = [
    {
      name: 'invalid after preview',
      results: [stream('invalid')],
      reason: 'rejected',
      code: 'bad',
    },
    {
      name: 'transient after preview',
      results: [stream('transient')],
      settle: [COMPAT],
      reason: 'failed',
      code: 'transient-after-preview',
    },
    {
      // the authorization-unreleased rule precedes the preview check
      name: 'not-sent transient after preview',
      results: [stream('transient')],
      reason: 'unresolved-effect',
      code: 'authorization-unreleased',
    },
  ];
  for (const row of rows) {
    const clock = makeClock();
    const chunks = [];
    const ports = makePorts(clock, {
      results: row.results,
      ...(row.settle === undefined ? {} : { settle: row.settle }),
      preview: handoffFor(clock, async (chunk) => void chunks.push(chunk)),
    });
    const outcome = await run(clock, ports);
    assert.equal(outcome.reason, row.reason, row.name);
    assert.equal(outcome.code, row.code, row.name);
    assert.equal(outcome.previewAttempted, true, row.name);
    assert.equal(count(ports.calls, 'reserve'), 1, row.name);
    assert.equal(chunks[0].mode, 'append');
    assert.equal(chunks[0].logicalAttemptId, 'task-1#1');
  }
});

test('a throwing, refusing, stalled or capped publisher gives the same outcome as no preview', async () => {
  const body = async (input) => {
    const seen = [];
    for (const piece of ['a', 'b', 'c'])
      seen.push(await input.emitPreview('append', piece));
    assert.deepEqual(seen, [true, true, true]);
    return candidate();
  };
  const clock = makeClock();
  const baseline = await run(clock, makePorts(clock, { results: [body] }));
  assert.equal(baseline.kind, 'accepted');
  assert.equal(baseline.previewAttempted, false);

  const rows = [
    {
      name: 'throws',
      publish: async () => {
        throw new Error('sink down');
      },
    },
    { name: 'refuses', publish: async () => false },
    {
      name: 'stalls',
      publish: () => new Promise(() => undefined),
      extra: { maxChunks: 1 },
    },
    {
      name: 'handoff overflow',
      publish: () => new Promise(() => undefined),
      extra: { maxChunks: 1 },
    },
  ];
  for (const row of rows) {
    const c = makeClock();
    const preview = handoffFor(c, row.publish, row.extra);
    const ports = makePorts(c, { results: [body], preview });
    const pending = run(c, ports);
    await c.advance(1_000);
    const outcome = await pending;
    assert.equal(outcome.kind, baseline.kind, row.name);
    assert.deepEqual(outcome.candidate, baseline.candidate, row.name);
    assert.equal(outcome.previewAttempted, true, row.name);
    assert.equal(count(ports.calls, 'reserve'), 1, row.name);
    assert.equal(preview.state(), 'off', row.name);
  }
});

test('policy preview caps turn preview off, emit keeps returning true, and generation finishes', async () => {
  const rows = [
    { name: 'count', overrides: { maxPreviewCount: 1 } },
    { name: 'bytes', overrides: { maxPreviewBytes: 1 } },
  ];
  for (const row of rows) {
    const clock = makeClock();
    const seen = [];
    const ports = makePorts(clock, {
      preview: handoffFor(clock, async (chunk) => void seen.push(chunk.value)),
      results: [
        async (input) => {
          assert.equal(await input.emitPreview('append', 'a'), true);
          assert.equal(await input.emitPreview('append', 'b'), true);
          return candidate();
        },
      ],
    });
    const outcome = await run(clock, ports, row.overrides);
    assert.equal(outcome.kind, 'accepted', row.name);
    assert.deepEqual(seen, ['a'], row.name);
    assert.equal(outcome.previewAttempted, true, row.name);
  }
});

test('emit returns true without preview and never sets previewAttempted', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [
      async (input) => {
        assert.equal(await input.emitPreview('append', 'a'), true);
        return candidate();
      },
    ],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.kind, 'accepted');
  assert.equal(outcome.previewAttempted, false);
});

test('emit never awaits the publisher: it resolves while the publisher never does', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    preview: handoffFor(clock, () => new Promise(() => undefined)),
    results: [
      async (input) => {
        assert.equal(await input.emitPreview('append', 'a'), true);
        return candidate();
      },
    ],
  });
  const pending = run(clock, ports);
  await clock.advance(1_000);
  assert.equal((await pending).kind, 'accepted');
});

test('the publisher drain is bounded and excluded from cleanup and the terminal state', async () => {
  const clock = makeClock();
  const preview = handoffFor(clock, () => new Promise(() => undefined));
  const ports = makePorts(clock, {
    preview,
    results: [
      async (input) => {
        await input.emitPreview('append', 'a');
        return candidate();
      },
    ],
  });
  const pending = run(clock, ports);
  await clock.advance(999);
  await clock.advance(1);
  const outcome = await pending;
  assert.equal(outcome.kind, 'accepted');
  assert.notEqual(outcome.reason, 'cleanup-unconfirmed');
  assert.deepEqual(
    clock.sleeps.filter((ms) => ms === 1_000),
    [1_000],
  );
});

test('a deadline stop still returns false from emit', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    preview: handoffFor(clock, async () => undefined),
    results: [
      async (input) => {
        clock.jump(10_000_000);
        assert.equal(await input.emitPreview('append', 'a'), false);
        return candidate();
      },
    ],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.kind, 'terminal');
});

test('unconfirmed cleanup refuses the next attempt and acceptance', async () => {
  const clock = makeClock();
  const accepted = makePorts(clock, {
    results: [{ ...candidate(), cleanup: 'unconfirmed' }],
  });
  const outcome = await run(clock, accepted);
  assert.equal(outcome.reason, 'cleanup-unconfirmed');

  const retry = makePorts(clock, {
    results: [{ ...result('transient'), cleanup: 'unconfirmed' }, candidate()],
  });
  const refused = await run(clock, retry);
  assert.equal(refused.reason, 'cleanup-unconfirmed');
  assert.equal(count(retry.calls, 'reserve'), 1);
  assert.equal(count(retry.calls, 'close:'), 1);
});

test('refuses an invalid policy before any port call', async () => {
  const clock = makeClock();
  for (const overrides of [
    { maxLogicalAttempts: 0 },
    { quantityPerAttempt: 101 },
    { cleanupMs: Infinity },
  ]) {
    const ports = makePorts(clock);
    await assert.rejects(run(clock, ports, overrides), RangeError);
    assert.deepEqual(ports.calls, []);
  }
});

test('an invalid observed quantity is never counted as zero and stops unresolved after settlement', async () => {
  const bad = [
    ['NaN', Number.NaN],
    ['Infinity', Infinity],
    ['negative', -1],
    ['fractional', 1.5],
    ['unsafe', Number.MAX_SAFE_INTEGER + 1],
    ['absent', undefined],
  ];
  for (const [name, quantity] of bad) {
    const clock = makeClock();
    const ports = makePorts(clock, {
      results: [{ ...candidate(), quantity }, candidate()],
    });
    // quantityCeiling would reject a counted overrun; an invalid value must not disable it or pass as zero
    const outcome = await run(clock, ports, {
      quantityCeiling: 15,
      quantityPerAttempt: 10,
    });
    assert.equal(outcome.kind, 'terminal', name);
    assert.equal(outcome.reason, 'unresolved-effect', name);
    assert.equal(outcome.code, 'quantity-invalid', name);
    assert.deepEqual(
      outcome.financial,
      { kind: 'unresolved', reason: 'possibly-dispatched' },
      name,
    );
    assert.equal(count(ports.calls, 'settle'), 1, name);
    assert.equal(count(ports.calls, 'generate'), 1, name);
    assert.equal(count(ports.calls, 'reserve'), 1, name);
  }
});

test('a thrown attempt is unresolved, not a known zero quantity', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [
      async () => {
        throw new Error('boom');
      },
    ],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.kind, 'terminal');
  assert.deepEqual(outcome.financial, {
    kind: 'unresolved',
    reason: 'possibly-dispatched',
  });
  assert.equal(count(ports.calls, 'settle'), 1);
  assert.equal(count(ports.calls, 'reserve'), 1);
});

test('an authorized transient settled not-sent is never resent', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [result('transient'), candidate()],
  });
  const outcome = await run(clock, ports);
  assert.equal(outcome.kind, 'terminal');
  assert.equal(outcome.reason, 'unresolved-effect');
  assert.equal(outcome.code, 'authorization-unreleased');
  assert.deepEqual(outcome.financial, {
    kind: 'unresolved',
    reason: 'possibly-dispatched',
  });
  assert.equal(count(ports.calls, 'generate'), 1);
  assert.equal(count(ports.calls, 'reserve'), 1);
  assert.equal(count(ports.calls, 'close:'), 1);
});

test('a settled-compatible transient keeps bounded backoff and fresh authorization', async () => {
  const clock = makeClock();
  const ports = makePorts(clock, {
    results: [result('transient'), candidate()],
    settle: [COMPAT, COMPAT],
  });
  const pending = run(clock, ports);
  await clock.advance(5_000);
  assert.equal((await pending).kind, 'accepted');
  assert.equal(count(ports.calls, 'reserve'), 2);
  assert.equal(count(ports.calls, 'authorize'), 2);
  assert.equal(count(ports.calls, 'generate'), 2);
});
