// Specification: the content-free telemetry of an attempt, SP-223 and SP-224. A real
// OpenTelemetry SDK provider collects the spans in memory.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, beforeEach, describe, it, vi } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import {
  call,
  provision,
  submitting,
  tools,
  type Harness,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';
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

/**
 * The attempt's span and its direct children as they finished: they run one after another, and
 * their start times come from a clock that may step back.
 */
function traceOf(attemptId: string) {
  const spans = exporter.getFinishedSpans();
  const [attempt, ...rest] = spans.filter(
    (span) =>
      span.name === 'invoke_agent storyteller' &&
      span.attributes['offscreen.story.attempt.id'] === attemptId,
  );
  assert.ok(attempt !== undefined, 'no attempt span');
  assert.equal(rest.length, 0);
  const children = spans.filter(
    (span) => span.parentSpanContext?.spanId === attempt.spanContext().spanId,
  );
  return { attempt, children };
}

const reportsOf = (h: Harness, attemptId: string) =>
  h.attemptEnds.filter((report) => report.attemptId === attemptId);

describe('attempt telemetry', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  beforeEach(() => {
    exporter.reset();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-226 SP-227 shows a submission held back by a refused call and totals the attempt', async () => {
    const { attemptId } = await opening(h);
    await h.runAttempt(
      attemptId,
      h.storyteller([
        tools(call('read_file', { path: 'absent.md' }), call('submit', {})),
        ...submitting({ text: PASSAGE }),
      ]),
    );

    const refused = traceOf(attemptId).children.filter(
      (span) => span.attributes['offscreen.tool.outcome'] === 'recoverable',
    );
    assert.deepEqual(
      refused.map(({ name, attributes }) => [name, attributes['error.type']]),
      [
        ['execute_tool read_file', 'file-not-found'],
        ['execute_tool submit', 'submission-not-run'],
      ],
    );
    const [report] = reportsOf(h, attemptId);
    assert.ok(report !== undefined);
    assert.equal(report.modelCalls, 3);
    assert.equal(report.toolCalls, 4);
    assert.equal(report.refusedCalls, 2);
    assert.equal(report.costEstimatedCalls, 0);
    assert.ok((report.costUsd ?? 0) > 0);
    assert.ok((report.inputTokens ?? 0) > 0);
    assert.ok((report.outputTokens ?? 0) > 0);
  });

  it('SP-182 ends an attempt the same when the exporter fails', async () => {
    const { attemptId } = await opening(h);
    vi.spyOn(exporter, 'export').mockImplementation(() => {
      throw new Error('export failed');
    });

    const end = await h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: PASSAGE })),
    );

    assert.deepEqual(end, { state: 'published', passage: 1 });
  });
});
