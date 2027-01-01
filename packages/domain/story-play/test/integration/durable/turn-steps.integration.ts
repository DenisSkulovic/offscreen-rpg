// Specification: the turn of an attempt as steps of its execution, on the Temporal test server with
// the converter and the pinned builds of the real Worker (SP-242 to SP-247, SP-253, SP-227, SP-258
// to SP-264). A Worker is lost between two steps, in a model call, in a tool call, in the end and
// near the deadline, and one is shut down during a tool call; the Worker itself is the harness's, which a short heartbeat limit notices quickly.
import assert from 'node:assert/strict';
import { context as telemetry } from '@opentelemetry/api';
import { Context } from '@temporalio/activity';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { admit, granted } from '../../fixtures/admit.js';
import { deferred } from '../../fixtures/deferred.js';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import {
  call,
  submitting,
  tools,
  type DurableHarness,
  type ProvisionOptions,
} from '../../fixtures/harness.js';
import { exporter } from '../../fixtures/run-spans.js';
import { storyAttemptWorkflowId } from '../../../src/worker/index.js';

telemetry.setGlobalContextManager(
  new AsyncLocalStorageContextManager().enable(),
);

const execution = (host: TemporalHost, attemptId: string) =>
  host.env.client.workflow.getHandle(storyAttemptWorkflowId(attemptId));

const eventsOf = async (host: TemporalHost, attemptId: string) =>
  (await execution(host, attemptId).fetchHistory()).events ?? [];

const statusOf = async (host: TemporalHost, attemptId: string) =>
  (await execution(host, attemptId).describe()).status.name;

/** The status once the execution has closed. */
async function closedAs(host: TemporalHost, attemptId: string) {
  await Promise.allSettled([execution(host, attemptId).result()]);
  return await statusOf(host, attemptId);
}

/** Each Activity of the execution in the order it was asked for, with the try it ended on. */
async function stepsOf(host: TemporalHost, attemptId: string) {
  const events = await eventsOf(host, attemptId);
  return events.flatMap((event) => {
    const scheduled = event.activityTaskScheduledEventAttributes;
    if (!scheduled) {
      return [];
    }
    const started = events.find(
      (other) =>
        other.activityTaskStartedEventAttributes?.scheduledEventId?.toString() ===
        event.eventId?.toString(),
    );
    const name = scheduled.activityType?.name ?? '';
    const call = name === 'attemptModelStep' || name === 'attemptToolCall';
    return [
      [
        name,
        call ? scheduled.activityId : '-',
        started?.activityTaskStartedEventAttributes?.attempt ?? 0,
      ],
    ];
  });
}

/** The steps of a turn of two model calls, each with one tool call, one of them tried again. */
const twoSteps = (attemptId: string, again?: string) =>
  [
    ['attemptPrepare', '-'],
    ['attemptModelStep', `${attemptId}:s1`],
    ['attemptToolCall', `${attemptId}:e0`],
    ['attemptModelStep', `${attemptId}:s2`],
    ['attemptToolCall', `${attemptId}:e1`],
    ['attemptFinish', '-'],
  ].map(([name, id]) => [name, id, id === again ? 2 : 1]);

/** The records of the attempt that its host was given (SP-481). */
const treesOf = (h: DurableHarness, attemptId: string) =>
  h.attemptRecords.filter(
    ({ attributes }) => attributes['offscreen.story.attempt.id'] === attemptId,
  );

const turnSpansOf = (attemptId: string) =>
  exporter
    .getFinishedSpans()
    .filter(
      (span) =>
        span.name === 'invoke_agent storyteller' &&
        span.attributes['offscreen.story.attempt.id'] === attemptId,
    );

/**
 * Every model call and tool call, whichever Worker ran it, is a child of one span that is not the
 * Activity's own, in the trace of the turn's span. That the number of the planned span follows from
 * the attempt is proved with Observability (OBS-51, OBS-53).
 */
function expectCallsUnderTurn(attemptId: string, calls: number) {
  const made = exporter
    .getFinishedSpans()
    .filter(
      (span) =>
        /^(?:chat|execute_tool) /u.test(span.name) &&
        span.attributes['offscreen.story.attempt.id'] === attemptId,
    );
  assert.equal(made.length, calls);
  const [turn] = turnSpansOf(attemptId);
  assert.ok(turn?.parentSpanContext, 'no span of the turn under its Activity');
  const parents = new Set(made.map((span) => span.parentSpanContext?.spanId));
  assert.equal(parents.size, 1);
  const [parent] = parents;
  assert.ok(parent);
  assert.notEqual(parent, turn.parentSpanContext.spanId);
  assert.deepEqual(
    new Set(made.map((span) => span.spanContext().traceId)),
    new Set([turn.spanContext().traceId]),
  );
}

const revisionsOf = (h: DurableHarness, attemptId: string) =>
  h.rows(
    `select r.path, r.revision from story_workspace_revision r
       join story_attempt a on a.step_id = r.step_id where a.id = $1`,
    [attemptId],
  );

const stateOf = async (h: DurableHarness, attemptId: string) =>
  (
    await h.rows('select state from story_attempt where id = $1', [attemptId])
  )[0]?.state;

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal({ shortWaits: true });
});
afterAll(async () => {
  await temporal.close();
});

/** A harness for the cases of one `describe`. */
function harness(options?: ProvisionOptions) {
  let made: DurableHarness | undefined;
  beforeAll(async () => {
    made = await provisionDurable(temporal, options);
  });
  afterAll(async () => {
    await made?.cleanup();
  });
  return {
    get h(): DurableHarness {
      assert.ok(made !== undefined);
      return made;
    },
  };
}

async function begin(h: DurableHarness) {
  const owner = await h.participant();
  return { owner, ...(await admit(h, owner)) };
}

describe('a Worker lost between two steps', () => {
  const held = harness();

  it('SP-242 SP-253 SP-227 SP-264 SP-481 goes on at the step it was at, each call under its own identity', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    const storyteller = h.storyteller(submitting({ text: 'Between.' }));
    exporter.reset();
    await h.executeUntilLost(attemptId, storyteller, {
      part: 'toolCall',
      nth: 1,
      when: 'before',
    });
    await h.replaceWorker();

    assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.deepEqual(
      await stepsOf(temporal, attemptId),
      twoSteps(attemptId, `${attemptId}:e0`),
    );
    const report = h.attemptEnds.find((end) => end.attemptId === attemptId);
    assert.equal(report?.toolCalls, 2);
    assert.equal(report.refusedCalls, 0);
    // SP-481: one tree of both Workers' calls, the one that was tried again once; its time is the
    // turn's (SP-482).
    const [tree, ...rest] = treesOf(h, attemptId);
    assert.deepEqual(rest, []);
    assert.deepEqual(
      tree?.children?.map(({ name }) => name),
      ['model call', 'model call', 'tool call', 'tool call'],
    );
    const [, , again] = tree.children ?? [];
    assert.ok(Number(again?.endedAtMs) > Number(again?.startedAtMs));
    assert.equal(turnSpansOf(attemptId).length, 1);
    expectCallsUnderTurn(attemptId, 4);
  }, 20_000);
});

describe('a Worker lost with a model call sent', () => {
  const held = harness();

  it('SP-242 the call is tried again and never sent again, and the attempt fails', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    const storyteller = h.storyteller(submitting({ text: 'Sent.' }));
    await h.executeUntilLost(attemptId, storyteller, { sentCall: 2 });
    await h.replaceWorker();

    assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'failed',
      reason: 'model_failure',
    });
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.deepEqual(
      (await stepsOf(temporal, attemptId)).filter(([, , tries]) => tries !== 1),
      [['attemptModelStep', `${attemptId}:s2`, 2]],
    );
  }, 20_000);
});

describe('a Worker lost in a tool call', () => {
  const held = harness();

  it('SP-242 a committed write is not made again, and the turn goes on', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    const storyteller = h.storyteller(submitting({ text: 'Written once.' }));
    await h.executeUntilLost(attemptId, storyteller, {
      part: 'toolCall',
      nth: 1,
      when: 'after',
    });
    await h.replaceWorker();

    assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.deepEqual(await revisionsOf(h, attemptId), [
      { path: 'passage.md', revision: 1 },
    ]);
    assert.deepEqual(
      await stepsOf(temporal, attemptId),
      twoSteps(attemptId, `${attemptId}:e0`),
    );
  }, 20_000);

  it('SP-244 a file that was read before the loss can be changed after it', async () => {
    const { h } = held;
    const { owner, storyId, attemptId } = await begin(h);
    const [write, submit] = submitting({});
    assert.ok(write && submit);
    const storyteller = h.storyteller([
      write,
      tools(call('read_file', { path: 'passage.md' })),
      tools(
        call('edit_file', {
          path: 'passage.md',
          old_string: 'gutters',
          new_string: 'holds',
        }),
      ),
      submit,
    ]);
    await h.executeUntilLost(attemptId, storyteller, 3);
    await h.replaceWorker();

    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).passage?.text,
      'The lamp holds.',
    );
  }, 20_000);
});

describe('a Worker lost in the end of an attempt', () => {
  const held = harness();

  it('SP-242 SP-481 the end is tried again, and leaves one passage, one report and one trace', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    const storyteller = h.storyteller(submitting({ text: 'Ended once.' }));
    await h.executeUntilLost(attemptId, storyteller, {
      part: 'finish',
      nth: 1,
      when: 'after',
    });
    await h.replaceWorker();

    assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.deepEqual(
      (await stepsOf(temporal, attemptId)).filter(([, , tries]) => tries !== 1),
      [['attemptFinish', '-', 2]],
    );
    const passages = await h.rows(
      `select p.number from story_passage p
         join story_attempt a on a.step_id = p.step_id where a.id = $1`,
      [attemptId],
    );
    assert.equal(passages.length, 1);
    const reports = h.attemptEnds.filter((end) => end.attemptId === attemptId);
    assert.equal(reports.length, 1);
    assert.equal(treesOf(h, attemptId).length, 1);
  }, 20_000);
});

describe('a Worker shut down during a tool call', () => {
  const held = harness();

  it('SP-57 SP-64 SP-242 the call runs again on the next Worker, which writes once and publishes', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    const storyteller = h.storyteller(submitting({ text: 'Redeployed.' }));
    const reached = deferred();
    h.atStep({ part: 'toolCall', nth: 1, when: 'before' }, async () => {
      reached.resolve(undefined);
      // The call goes on once the shutdown has told it to stop.
      await Context.current().cancelled.catch(() => undefined);
    });
    await h.execute(attemptId, storyteller);
    await reached.promise;
    await h.shutDownWorkers();
    await h.replaceWorker();

    assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.deepEqual(await revisionsOf(h, attemptId), [
      { path: 'passage.md', revision: 1 },
    ]);
    assert.deepEqual(
      await stepsOf(temporal, attemptId),
      twoSteps(attemptId, `${attemptId}:e0`),
    );
  }, 20_000);
});

describe('a Worker lost near the deadline', () => {
  // 3 s more than the reserve of the final step, 30 s: a turn judged by the time of the second
  // Worker would find that reserve reached at its first step.
  const policy = (cap: string) => ({
    cap,
    steps: 8,
    toolCalls: 40,
    tokens: 20_000,
    deadlineMs: 33_000,
  });
  const held = harness({
    policy: {
      opening: { live: policy('4000000'), scripted: policy('1000000') },
    },
  });

  // About 6 s: the Worker is replaced only once less than the reserve is left.
  it('SP-243 an answer taken before the loss is kept when the time left is short', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    const storyteller = h.storyteller(submitting({ text: 'In time.' }));
    await h.executeUntilLost(attemptId, storyteller, 2);
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    await h.replaceWorker();

    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.deepEqual(storyteller.sends, [1, 1]);
  }, 30_000);
});

describe('a step that keeps failing', () => {
  const held = harness();

  it('SP-246 SP-254 SP-258 ends the execution as failed after its last try, records no failure and leaves the attempt to recovery', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    h.atStep({ part: 'toolCall', when: 'before' }, () =>
      Promise.reject(new Error('the database is gone')),
    );
    exporter.reset();
    await h.execute(attemptId, h.storyteller(submitting({ text: 'Never.' })));

    assert.equal(await closedAs(temporal, attemptId), 'FAILED');
    assert.deepEqual((await stepsOf(temporal, attemptId)).at(-1), [
      'attemptToolCall',
      `${attemptId}:e0`,
      5,
    ]);
    assert.equal(await stateOf(h, attemptId), 'running');
    await h.runRecovery();
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'failed',
      reason: 'model_failure',
    });
    assert.deepEqual(turnSpansOf(attemptId), []);
  }, 20_000);
});

describe('a database away for a while', () => {
  const held = harness();

  // The waits between the tries are cut short on this server; SP-258 above holds their length.
  it('SP-348 a tool step that succeeds on its fifth try publishes its passage', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    let away = 4;
    h.atStep({ part: 'toolCall', when: 'before' }, () => {
      if (away === 0) {
        return Promise.resolve();
      }
      away -= 1;
      return Promise.reject(new Error('the database is away'));
    });
    await h.execute(attemptId, h.storyteller(submitting({ text: 'Back.' })));

    assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
  }, 20_000);
});

describe('an execution cancelled from outside', () => {
  const held = harness();

  it.each([
    { how: 'goes on', thrown: undefined },
    { how: 'throws', thrown: new Error('wire not captured') },
  ])(
    'SP-247 records no end of its turn and takes no further step when its step $how',
    async ({ thrown }) => {
      const { h } = held;
      const { attemptId } = await begin(h);
      const reached = deferred();
      h.atStep({ part: 'modelStep', nth: 1, when: 'before' }, async () => {
        reached.resolve(undefined);
        // The step goes on only once its Activity was told of the cancellation.
        await Context.current().cancelled.catch(() => undefined);
        if (thrown !== undefined) {
          throw thrown;
        }
      });
      await h.execute(attemptId, h.storyteller(submitting({ text: 'No.' })));
      await reached.promise;

      await execution(temporal, attemptId).cancel();

      assert.equal(await closedAs(temporal, attemptId), 'CANCELLED');
      assert.deepEqual(
        (await stepsOf(temporal, attemptId)).map(([name]) => name),
        ['attemptPrepare', 'attemptModelStep'],
      );
      assert.equal(await stateOf(h, attemptId), 'running');
    },
    20_000,
  );
});

describe('a permission lost between two steps', () => {
  const held = harness();

  it.each([
    { what: 'a write', part: 'toolCall', nth: 1, tool: 'write_file' },
    { what: 'a read', part: 'toolCall', nth: 1, tool: 'list_files' },
    { what: 'a model call', part: 'modelStep', nth: 2, tool: 'write_file' },
  ] as const)(
    'SP-64 SP-481 is read again before $what, and nothing more is sent',
    async ({ part, nth, tool }) => {
      const { h } = held;
      const { storyId, attemptId } = await begin(h);
      const script = submitting({ text: 'Erased.' });
      const storyteller = h.storyteller(
        tool === 'list_files' ? [tools(call(tool, {})), ...script] : script,
      );
      let writes: number | undefined;
      h.atStep({ part, nth, when: 'before' }, async () => {
        writes = (await revisionsOf(h, attemptId)).length;
        // The story's texts stay: only the live read of the permission can stop the turn.
        await h.exec(
          'update story_member set can_admin = false, can_play = false where story_id = $1',
          [storyId],
        );
      });
      await h.execute(attemptId, storyteller);

      assert.equal(await closedAs(temporal, attemptId), 'COMPLETED');
      assert.deepEqual(await h.awaitEnd(attemptId), {
        state: 'failed',
        reason: 'cancelled',
      });
      assert.deepEqual(storyteller.sends, [1]);
      assert.equal(writes, part === 'toolCall' ? 0 : 1);
      // What was stopped is an error in the trace; a read's record alone says that it was applied.
      const toolCalls = treesOf(h, attemptId)
        .flatMap(({ children }) => children ?? [])
        .filter(({ name }) => name === 'tool call');
      assert.deepEqual(
        toolCalls.map(({ failed, attributes }) => [
          attributes['tool.name'],
          attributes['offscreen.tool.outcome'],
          failed,
        ]),
        [part === 'toolCall' ? [tool, 'cancelled', true] : [tool, 'ok', false]],
      );
    },
    20_000,
  );
});

describe('a stored payload that is gone', () => {
  const held = harness();

  // Its own server: what it loses stays lost for every execution of the server.
  it('SP-263 a step whose input cannot be read is not tried again, and no call is sent again', async () => {
    const { h } = held;
    const { attemptId } = await begin(h);
    // Above the size at which a payload leaves the history.
    const storyteller = h.storyteller(
      submitting({ text: 'x'.repeat(150_000) }),
    );
    temporal.loseLaterPayloads();
    await h.execute(attemptId, storyteller);

    assert.equal(await closedAs(temporal, attemptId), 'FAILED');
    const failures = (await eventsOf(temporal, attemptId)).flatMap(
      (event) =>
        event.activityTaskFailedEventAttributes?.failure?.applicationFailureInfo
          ?.type ?? [],
    );
    assert.deepEqual(failures, ['PayloadDecodeError']);
    assert.deepEqual((await stepsOf(temporal, attemptId)).at(-1), [
      'attemptToolCall',
      `${attemptId}:e0`,
      1,
    ]);
    await h.runRecovery();
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'failed',
      reason: 'model_failure',
    });
    assert.deepEqual(storyteller.sends, [1]);
  }, 20_000);
});
