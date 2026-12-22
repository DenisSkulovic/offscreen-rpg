// Specification: the content-free telemetry of an attempt, SP-223 and SP-224. A real
// OpenTelemetry SDK provider collects the spans in memory.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  UNKNOWN_OUTCOME,
  type Harness,
} from '../harness.js';
import { isRefusal, type Result } from '../target.js';
import { randomUUID } from 'node:crypto';

const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

const PROMPT = 'A harbor town where the bells ring backwards.';
const PASSAGE = 'Bells ring under the quay.';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

async function opening(h: Harness) {
  const owner = await h.participant();
  const { storyId } = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: PROMPT,
    }),
  );
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined, 'no attempt was started');
  return { owner, storyId, attemptId };
}

/** The attempt's span and, in start order, its direct children. */
function traceOf(attemptId: string) {
  const spans = exporter.getFinishedSpans();
  const [attempt, ...rest] = spans.filter(
    (span) =>
      span.name === 'invoke_agent storyteller' &&
      span.attributes['offscreen.story.attempt.id'] === attemptId,
  );
  assert.ok(attempt !== undefined, 'no attempt span');
  assert.equal(rest.length, 0);
  const children = spans
    .filter(
      (span) => span.parentSpanContext?.spanId === attempt.spanContext().spanId,
    )
    .sort(
      (a, b) =>
        a.startTime[0] - b.startTime[0] || a.startTime[1] - b.startTime[1],
    );
  return { attempt, children };
}

const outcomeOf = ({ attributes }: ReadableSpan) => [
  attributes['offscreen.story.attempt.outcome'],
  attributes['offscreen.story.attempt.reason'],
];

const reportsOf = (h: Harness, attemptId: string) =>
  h.attemptEnds.filter((report) => report.attemptId === attemptId);

const nothingWritten = () =>
  JSON.stringify(
    exporter.getFinishedSpans().map(({ name, attributes, events, status }) => ({
      name,
      attributes,
      events,
      status,
    })),
  );

describe('attempt telemetry', () => {
  let h: Harness;
  before(async () => {
    h = await provision();
  });
  beforeEach(() => {
    exporter.reset();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-223 SP-224 traces a published attempt with its model and tool calls and reports its end, content-free', async () => {
    const { storyId, attemptId } = await opening(h);
    await h.runAttempt(
      attemptId,
      h.storyteller([
        tools(call('read_file', { path: 'absent.md' })),
        ...submitting({ text: PASSAGE }),
      ]),
    );

    const { attempt, children } = traceOf(attemptId);
    assert.equal(attempt.name, 'invoke_agent storyteller');
    assert.equal(attempt.instrumentationScope.name, 'offscreen.story-play');
    assert.deepEqual(attempt.attributes, {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'storyteller',
      'offscreen.story.id': storyId,
      'offscreen.story.attempt.id': attemptId,
      'offscreen.story.step.kind': 'opening',
      'offscreen.story.mode': 'scripted',
      'offscreen.story.attempt.outcome': 'published',
      'offscreen.story.turn.code': 'ok',
    });
    assert.notEqual(attempt.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(
      children.map(({ name }) => name.replace(/^chat .+/, 'chat')),
      [
        'chat',
        'execute_tool read_file',
        'chat',
        'execute_tool write_file',
        'chat',
        'execute_tool submit',
      ],
    );
    // SP-225: every span of the attempt is found by its story or attempt id.
    for (const child of children) {
      assert.equal(child.attributes['offscreen.story.id'], storyId, child.name);
      assert.equal(
        child.attributes['offscreen.story.attempt.id'],
        attemptId,
        child.name,
      );
    }
    const tool = children.filter(({ name }) => name.startsWith('execute_tool'));
    const [read, write] = tool;
    assert.ok(read !== undefined && write !== undefined);
    assert.deepEqual(read.attributes, {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'read_file',
      'offscreen.tool.ordinal': 0,
      'offscreen.story.id': storyId,
      'offscreen.story.attempt.id': attemptId,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': 'file-not-found',
    });
    assert.equal(read.status.code, SpanStatusCode.ERROR);
    assert.equal(write.attributes['offscreen.tool.outcome'], 'ok');
    assert.notEqual(write.status.code, SpanStatusCode.ERROR);

    assert.deepEqual(reportsOf(h, attemptId), [
      {
        storyId,
        attemptId,
        stepKind: 'opening',
        mode: 'scripted',
        outcome: 'published',
      },
    ]);
    for (const content of [PROMPT, PASSAGE, 'absent.md', 'passage.md']) {
      assert.ok(!nothingWritten().includes(content), content);
      assert.ok(!JSON.stringify(h.attemptEnds).includes(content), content);
    }
  });

  it('SP-223 SP-224 shows a failed attempt with its reason', async () => {
    const { attemptId } = await opening(h);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));

    const { attempt } = traceOf(attemptId);
    assert.deepEqual(outcomeOf(attempt), ['failed', 'model_failure']);
    assert.equal(attempt.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(
      reportsOf(h, attemptId).map((r) => [r.outcome, r.reason]),
      [['failed', 'model_failure']],
    );
  });

  it('SP-223 SP-224 shows an attempt held for an unknown model outcome', async () => {
    const { attemptId } = await opening(h);
    await h.runAttempt(attemptId, h.storyteller([UNKNOWN_OUTCOME]));

    const { attempt } = traceOf(attemptId);
    assert.deepEqual(outcomeOf(attempt), ['held', 'unknown_model_outcome']);
    assert.equal(attempt.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(
      reportsOf(h, attemptId).map((r) => [r.outcome, r.reason]),
      [['held', 'unknown_model_outcome']],
    );
  });

  it('SP-224 reports an attempt held for an unknown tool effect', async () => {
    const { attemptId } = await opening(h);
    await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'tool_unknown',
      call: 1,
    });

    assert.deepEqual(
      reportsOf(h, attemptId).map((r) => [r.outcome, r.reason]),
      [['held', 'unknown_tool_effect']],
    );
  });

  it('SP-223 SP-224 shows an interrupted run, and reports the publication recovery completes later, once', async () => {
    const { attemptId } = await opening(h);
    await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'after_seal',
    });
    assert.deepEqual(outcomeOf(traceOf(attemptId).attempt), [
      'interrupted',
      undefined,
    ]);
    assert.deepEqual(reportsOf(h, attemptId), []);

    await h.recover({ executionEnded: true });
    await h.recover({ executionEnded: true });

    assert.deepEqual(
      reportsOf(h, attemptId).map((r) => r.outcome),
      ['published'],
    );
  });

  it('SP-224 reports an attempt recovery fails', async () => {
    const { attemptId } = await opening(h);
    h.clock.advance(7 * 24 * 60 * 60 * 1000);

    await h.recover({ executionEnded: true });

    assert.deepEqual(
      reportsOf(h, attemptId).map((r) => [r.outcome, r.reason]),
      [['failed', 'deadline']],
    );
  });
});
