// Specification: the spans of an attempt and the report of its end, SP-223 to SP-227, and that
// neither changes an outcome (SP-182). A real OpenTelemetry SDK provider collects the spans; the
// database is scripted and Usage is its fake. Whole attempts are proved in attempt-telemetry.integration.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { getTableColumns, type Table } from 'drizzle-orm';
import {
  scriptedDatabase,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { story } from '@offscreen/stories/db';
import { modelCall } from '@offscreen/model-execution/db';
import {
  fakeUsage,
  type FakeUsage,
  type SeededAttempt,
  type SeededOperation,
} from '@offscreen/usage/testing';
import { createAttemptEndServices } from '../../../src/story-play.module.js';
import type { RunningAttempt } from '../../../src/writing-a-passage/running-attempt.types.js';
import { settleAttemptCalls } from '../../../src/attempt/recovery-calls.js';
import {
  traceRefused,
  traceRun,
  traceTool,
} from '../../../src/attempt/telemetry.js';
import type { AttemptEndReport } from '../../../src/attempt-end.types.js';
import { storyAttempt, storyStep } from '../../../src/db/tables/progression.js';
import { REPO_ROOT } from '../../fixtures/repo-root.js';

const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);

const NOW = '2026-12-22T10:00:00.000Z';
const STORY = '00000000-0000-4000-8000-000000000003';
const ATTEMPT = '00000000-0000-4000-8000-00000000000a';
const OPERATION = '00000000-0000-4000-8000-000000000002';
const STEP = '00000000-0000-4000-8000-000000000001';

const runningAttempt: RunningAttempt = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: STEP,
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: OPERATION,
  executionRef: 'exec',
  startedAt: new Date(NOW),
  capMicrousd: 500,
};

type Values = Readonly<Record<string, unknown>>;

/** A whole row by column name, from the values the application names by its own keys. */
const rowOf = (table: Table, values: Values): Values =>
  Object.fromEntries(
    Object.entries(getTableColumns(table)).map(([key, column]) => [
      column.name,
      values[key] ?? null,
    ]),
  );

const usageCall = (
  call: Pick<SeededAttempt, 'attemptId'> & Partial<SeededAttempt>,
): SeededAttempt => ({
  attemptKey: `key-${call.attemptId}`,
  amountMicrousd: 100n,
  ...call,
});

interface World {
  /** The attempt's row; absent for an attempt that is gone. */
  readonly attempt?: Values;
  readonly kind?: 'opening' | 'continuation';
  readonly calls?: readonly SeededAttempt[];
  /** A model call possibly sent whose attempt Usage does not have. */
  readonly openCall?: boolean;
  /** Overrides of the closed Usage operation; null when it is missing. */
  readonly operation?: Partial<SeededOperation> | null;
  /** Tells Usage what to answer in place of what it holds. */
  readonly tell?: (usage: FakeUsage) => void;
}

/** What the case holds beyond an ordinary attempt; each of it must be asked. */
function factsOf(world: World): ExpectedStatement[] {
  const facts: ExpectedStatement[] = [];
  if (world.openCall === true) {
    const call = rowOf(modelCall, {
      operationId: OPERATION,
      scopeId: STORY,
      ordinal: 1,
      reservationKey: 'key',
      state: 'authorized',
    });
    facts.push({
      statement: 'from "model_call" where "model_call"."operation_id" = $1',
      values: [OPERATION],
      answer: storedRows([call]),
    });
  }
  return facts;
}

const prefixed = (prefix: string, row: Values): Values =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [`${prefix}_${key}`, value]),
  );

/** Usage with the attempt's operation, closed as failed unless the case says otherwise. */
function usageOf(world: World): FakeUsage {
  const usage = fakeUsage({
    operations:
      world.operation === null
        ? []
        : [
            {
              operationId: OPERATION,
              execution: 'exec',
              closedAt: NOW,
              outcome: 'failed',
              attempts: world.calls ?? [],
              ...world.operation,
            },
          ],
  });
  world.tell?.(usage);
  return usage;
}

function configOf(world: World, ended?: (report: AttemptEndReport) => unknown) {
  const attempt = {
    id: ATTEMPT,
    stepId: STEP,
    storyId: STORY,
    operationId: OPERATION,
    executionRef: 'exec',
    ...world.attempt,
  };
  const present = (row: Values) => (world.attempt === undefined ? [] : [row]);
  // What each report or close reads differs, so the shared rows are optional; the facts a case
  // gives beyond them are not.
  const background: ExpectedStatement[] = [
    {
      // Joined tables are read by position: the columns of both share names.
      statement: 'from "story_attempt" inner join "story_step"',
      values: [ATTEMPT],
      answer: present({
        ...prefixed('attempt', rowOf(storyAttempt, attempt)),
        ...rowOf(storyStep, {
          id: STEP,
          storyId: STORY,
          kind: world.kind ?? 'opening',
        }),
      }),
    },
    {
      statement: 'from "story_attempt" where "story_attempt"."id" = $1',
      values: [ATTEMPT],
      answer: storedRows(present(rowOf(storyAttempt, attempt))),
    },
    {
      statement:
        /^update "story_attempt" set .* where .*"story_attempt"."id" = \$/,
      values: [ATTEMPT],
      answer: storedRows(present(rowOf(storyAttempt, attempt))),
    },
    {
      statement: 'from "story" where "story"."id" = $1',
      values: [STORY],
      answer: storedRows([rowOf(story, { id: STORY })]),
    },
    {
      statement: 'from "model_call" where "model_call"."operation_id" = $1',
      values: [OPERATION],
    },
  ];
  const { db, statements } = scriptedDatabase([
    ...factsOf(world),
    ...background.map((statement) => ({ ...statement, optional: true })),
  ]);
  return {
    statements,
    config: {
      db,
      usage: usageOf(world).services,
      clock: () => new Date(NOW),
      notify: () => undefined,
      ...(ended !== undefined && {
        attemptEnded: async (report: AttemptEndReport) => {
          await ended(report);
        },
      }),
    },
  };
}

/** A scripted attempt whose end reports are collected. */
function reported(world: World) {
  const reports: AttemptEndReport[] = [];
  return {
    ...configOf(world, (report) => reports.push(report)),
    reports,
  };
}

/** The attribute keys the development collector declares for the scope; one more drops the span (OBG-4). */
const DECLARED = new Set(
  /keep_keys\(span\.attributes, \[(.*)\]\).*"offscreen\.story-play"$/mu
    .exec(
      readFileSync(
        join(REPO_ROOT, 'infra/platform/observability/dev/collector.yaml'),
        'utf8',
      ),
    )?.[1]
    ?.match(/[^", ]+/gu),
);

function onlySpan() {
  const [span, ...rest] = exporter.getFinishedSpans();
  assert.ok(span !== undefined, 'no span');
  assert.equal(rest.length, 0);
  assert.deepEqual(
    Object.keys(span.attributes).filter((key) => !DECLARED.has(key)),
    [],
    'the collector would drop this span',
  );
  return span;
}

const IDENTITY = {
  'offscreen.story.id': STORY,
  'offscreen.story.attempt.id': ATTEMPT,
};

const invocation = {
  ordinal: 3,
  effectKey: 'turn:e3',
  toolName: 'write_file',
  toolCallId: 'call-3',
  input: { path: 'secret-place.md' },
};

beforeEach(() => {
  exporter.reset();
});

describe('the span of a run', () => {
  it('SP-223 names the attempt, its outcome, reason and turn code, and marks a failure', async () => {
    const end = {
      outcome: 'failed',
      reason: 'work_limit',
      turnCode: 'step-limit',
    } as const;
    assert.equal(
      await traceRun(runningAttempt, () => Promise.resolve(end)),
      end,
    );

    const span = onlySpan();
    assert.equal(span.name, 'invoke_agent storyteller');
    assert.deepEqual(span.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'storyteller',
      'offscreen.story.step.kind': 'opening',
      'offscreen.story.mode': 'scripted',
      'offscreen.story.attempt.outcome': 'failed',
      'offscreen.story.attempt.reason': 'work_limit',
      'offscreen.story.turn.code': 'step-limit',
    });
    assert.equal(span.status.code, SpanStatusCode.ERROR);
  });

  it('SP-223 a published run is no error and has no reason', async () => {
    await traceRun(runningAttempt, () =>
      Promise.resolve({ outcome: 'published' as const }),
    );
    const { attributes, status } = onlySpan();
    assert.equal(attributes['offscreen.story.attempt.outcome'], 'published');
    assert.ok(!('offscreen.story.attempt.reason' in attributes));
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-223 a run that throws is interrupted, and the error passes unchanged and unwritten', async () => {
    const error = new Error('secret detail');
    await assert.rejects(
      traceRun(runningAttempt, () => Promise.reject(error)),
      (thrown) => thrown === error,
    );
    const { attributes, status, events } = onlySpan();
    assert.equal(attributes['offscreen.story.attempt.outcome'], 'interrupted');
    assert.deepEqual(status, { code: SpanStatusCode.ERROR });
    assert.deepEqual(events, []);
  });
});

describe('the span of a tool call', () => {
  it('SP-223 SP-225 carries the tool, its ordinal and a bounded refusal code, never its input or detail', async () => {
    await traceTool(runningAttempt, invocation, true, () =>
      Promise.resolve({
        kind: 'recoverable',
        code: 'input-too-large',
        detail: 'secret-place.md is too large',
      }),
    );
    const span = onlySpan();
    assert.equal(span.name, 'execute_tool write_file');
    assert.deepEqual(span.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'write_file',
      'offscreen.tool.ordinal': 3,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': 'input-too-large',
    });
    assert.deepEqual(span.status, { code: SpanStatusCode.ERROR });
  });

  it('SP-223 a success is no error, and a tool the agent does not have is named unknown', async () => {
    await traceTool(runningAttempt, invocation, false, () =>
      Promise.resolve({ kind: 'ok', output: 'secret' }),
    );
    const { name, attributes, status } = onlySpan();
    assert.equal(name, 'execute_tool unknown');
    assert.equal(attributes['offscreen.tool.outcome'], 'ok');
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-223 a tool that throws leaves an unknown outcome', async () => {
    await assert.rejects(
      traceTool(runningAttempt, invocation, true, () =>
        Promise.reject(new Error('lost')),
      ),
      /lost/,
    );
    assert.equal(onlySpan().attributes['offscreen.tool.outcome'], 'unknown');
  });

  it('SP-226 a call refused without being invoked is a span with its code', () => {
    traceRefused(
      runningAttempt,
      { ordinal: 4, code: 'submission-not-run' },
      'submit',
    );
    const span = onlySpan();
    assert.equal(span.name, 'execute_tool submit');
    assert.deepEqual(span.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'submit',
      'offscreen.tool.ordinal': 4,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': 'submission-not-run',
    });
  });
});

const openCallsOf = (config: Parameters<typeof createAttemptEndServices>[0]) =>
  createAttemptEndServices(config).modelExecution.openCalls;

describe('the report of an end', () => {
  const calls = [
    usageCall({
      attemptId: 'a',
      state: 'settled',
      costUsd: '0.0015',
      measurements: { input_tokens: 100, output_tokens: 20 },
    }),
    usageCall({ attemptId: 'b', state: 'authorized' }),
    usageCall({ attemptId: 'c', state: 'released' }),
    usageCall({
      attemptId: 'd',
      state: 'settled',
      costUsd: '0.001',
      basis: 'estimated',
    }),
  ];

  it('SP-224 SP-227 an ended attempt reports its totals, counting only calls possibly sent, and the estimated costs apart', async () => {
    const { config, reports } = reported({
      attempt: { state: 'failed' },
      calls,
    });
    await createAttemptEndServices(config).reports.reportEnd(ATTEMPT, {
      outcome: 'failed',
      reason: 'model_failure',
      tally: { toolCalls: 5, refusedCalls: 1 },
    });
    assert.deepEqual(reports, [
      {
        storyId: STORY,
        attemptId: ATTEMPT,
        stepKind: 'opening',
        mode: 'scripted',
        outcome: 'failed',
        reason: 'model_failure',
        modelCalls: 3,
        inputTokens: 100,
        outputTokens: 20,
        costUsd: 0.0025,
        costEstimatedCalls: 1,
        toolCalls: 5,
        refusedCalls: 1,
      },
    ]);
  });

  it('SP-224 a failure reports the reason on record: cancelled when cancellation was asked', async () => {
    const { config, reports } = reported({
      attempt: { state: 'running', cancelRequestedAt: new Date(NOW) },
    });
    assert.deepEqual(
      await createAttemptEndServices(config).failAttempt.fail(
        runningAttempt,
        'deadline',
      ),
      {
        reason: 'cancelled',
      },
    );
    assert.deepEqual(
      reports.map(({ outcome, reason }) => [outcome, reason]),
      [['failed', 'cancelled']],
    );

    const plain = reported({ attempt: { state: 'running' } });
    await createAttemptEndServices(plain.config).failAttempt.fail(
      runningAttempt,
      'deadline',
    );
    assert.deepEqual(
      plain.reports.map(({ reason }) => reason),
      ['deadline'],
    );
  });

  it('SP-224 an attempt erasure already failed reports the reason it holds and is not written again', async () => {
    const { config, reports, statements } = reported({
      attempt: { state: 'failed', failureReason: 'cancelled' },
    });
    await createAttemptEndServices(config).failAttempt.fail(
      runningAttempt,
      'deadline',
    );
    assert.deepEqual(
      reports.map(({ reason }) => reason),
      ['cancelled'],
    );
    assert.ok(!statements.some(({ text }) => text.startsWith('update')));
  });

  it('SP-224 a published continuation reports its kind and no reason', async () => {
    const { config, reports } = reported({
      attempt: { state: 'published' },
      kind: 'continuation',
    });
    await createAttemptEndServices(config).reports.reportEnd(ATTEMPT, {
      outcome: 'published',
    });
    assert.deepEqual(
      reports.map(({ stepKind }) => stepKind),
      ['continuation'],
    );
    assert.ok(reports.every((report) => !('reason' in report)));
  });

  it('SP-46 SP-224 a failure that was not recorded throws and reports nothing', async () => {
    const attempt = { state: 'running' };
    const refused = reported({ attempt, operation: { execution: 'other' } });
    await assert.rejects(
      createAttemptEndServices(refused.config).failAttempt.fail(
        runningAttempt,
        'deadline',
      ),
      /failed close refused: denied/,
    );
    const busy = reported({
      attempt,
      tell: (usage) => {
        usage.answer('financeTransaction', {
          status: 'denied',
          reason: 'busy',
        });
      },
    });
    await assert.rejects(
      createAttemptEndServices(busy.config).failAttempt.fail(
        runningAttempt,
        'deadline',
      ),
      /the failure was not recorded: denied/,
    );
    assert.deepEqual([...refused.reports, ...busy.reports], []);
  });

  it('SP-182 an attempt whose operation cannot be read gets no report and no error', async () => {
    const { config, reports } = reported({
      attempt: { state: 'published' },
      operation: null,
    });
    await createAttemptEndServices(config).reports.reportEnd(ATTEMPT, {
      outcome: 'published',
    });
    assert.deepEqual(reports, []);
  });

  it('SP-82 SP-224 a sealed attempt, or one that ended elsewhere, is neither failed nor reported', async () => {
    for (const state of ['sealed', 'published', 'fenced']) {
      const { config, reports, statements } = reported({ attempt: { state } });
      assert.equal(
        await createAttemptEndServices(config).failAttempt.fail(
          runningAttempt,
          'deadline',
        ),
        'other',
      );
      assert.deepEqual(reports, []);
      assert.ok(!statements.some(({ text }) => text.startsWith('update')));
    }
  });

  it('SP-224 an attempt that is gone, or a host that wants no report, gets none', async () => {
    const { config, reports, statements } = reported({});
    await createAttemptEndServices(config).reports.reportEnd(ATTEMPT, {
      outcome: 'published',
    });
    assert.equal(
      await createAttemptEndServices(config).failAttempt.fail(
        runningAttempt,
        'deadline',
      ),
      'other',
    );
    assert.deepEqual(reports, []);
    assert.ok(!statements.some(({ text }) => text.startsWith('update')));

    const silent = configOf({ attempt: { state: 'published' } });
    await createAttemptEndServices(silent.config).reports.reportEnd(ATTEMPT, {
      outcome: 'published',
    });
    assert.deepEqual(silent.statements, []);
  });

  it('SP-182 a failing report changes nothing', async () => {
    const { config } = configOf({ attempt: { state: 'running' } }, () =>
      Promise.reject(new Error('sink down')),
    );
    assert.deepEqual(
      await createAttemptEndServices(config).failAttempt.fail(
        runningAttempt,
        'deadline',
      ),
      {
        reason: 'deadline',
      },
    );
  });

  it('SP-227 a report that never finishes is left behind after 5 seconds', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let asked: () => void = () => undefined;
    const sinkAsked = new Promise<void>((resolve) => {
      asked = resolve;
    });
    const { config } = configOf({ attempt: { state: 'running' } }, () => {
      asked();
      return new Promise(() => undefined);
    });
    let done = false;
    const report = createAttemptEndServices(config)
      .reports.reportEnd(ATTEMPT, {
        outcome: 'published',
      })
      .then(() => {
        done = true;
      });
    await sinkAsked;
    t.mock.timers.tick(4_999);
    await new Promise(setImmediate);
    assert.equal(done, false);
    t.mock.timers.tick(1);
    await report;
  });
});

it('SP-115 SP-112 settling what an ended execution left open asks for its model calls and never for its tool effects', async () => {
  const { config, statements } = configOf({ attempt: {} });
  await settleAttemptCalls(openCallsOf(config), runningAttempt);
  assert.ok(!statements.some(({ text }) => text.includes('story_tool_call')));
});

it('SP-115 a model call Usage has no attempt for is an error', async () => {
  const { config } = configOf({ attempt: {}, openCall: true });
  await assert.rejects(
    settleAttemptCalls(openCallsOf(config), runningAttempt),
    /was not settled/,
  );
});
