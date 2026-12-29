// Specification: the report of an attempt's end, SP-226 and SP-227: its totals are read from the
// attempt's Usage records. Its spans are proved in attempt-trace.state and tool-span.state.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  call,
  provision,
  submitting,
  tools,
  type Harness,
} from '../fixtures/harness.js';
import { isRefusal } from '../fixtures/target.js';
import { startWithOpening } from '../fixtures/start-opening.js';

describe('attempt telemetry', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-226 SP-227 the report totals the calls, tokens and cost Usage holds for the attempt', async () => {
    const owner = await h.participant();
    const started = await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: 'A harbor town where the bells ring backwards.',
    });
    assert.ok(!isRefusal(started));
    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined, 'no attempt was started');
    await h.runAttempt(
      attemptId,
      h.storyteller([
        tools(call('read_file', { path: 'absent.md' }), call('submit', {})),
        ...submitting({}),
      ]),
    );

    const [recorded] = await h.rows<{ cost: number }>(
      `select sum(u.cost_usd)::float8 as cost from usage_attempt u
         join story_attempt a on a.operation_id = u.operation_id where a.id = $1`,
      [attemptId],
    );
    const [report, ...rest] = h.attemptEnds.filter(
      (ended) => ended.attemptId === attemptId,
    );
    assert.deepEqual(rest, []);
    assert.ok(report !== undefined);
    assert.equal(report.modelCalls, 3);
    assert.equal(report.toolCalls, 4);
    assert.equal(report.refusedCalls, 2);
    assert.equal(report.costEstimatedCalls, 0);
    assert.ok((report.costUsd ?? 0) > 0);
    assert.equal(report.costUsd, recorded?.cost);
    assert.ok((report.inputTokens ?? 0) > 0);
    assert.ok((report.outputTokens ?? 0) > 0);
  });
});
