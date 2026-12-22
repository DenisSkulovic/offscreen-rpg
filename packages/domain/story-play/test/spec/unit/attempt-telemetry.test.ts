// Specification: the spans of an attempt and the report of its end, SP-223 to SP-227, and that
// neither changes an outcome (SP-182). A real OpenTelemetry SDK provider collects the spans; the
// database is scripted. Whole attempts are proved in attempt-telemetry.integration.
import assert from 'node:assert/strict';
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
import { usageAttempt, usageOperation } from '@offscreen/usage/db';
import { failAttempt, holdAttempt } from '../../../src/attempt/close.js';
import type { AttemptContext } from '../../../src/attempt/context.js';
import { unknownOutcomeOf } from '../../../src/attempt/recovery-calls.js';
import { reportAttemptEnd } from '../../../src/attempt/reports.js';
import {
  traceRefused,
  traceRun,
  traceTool,
} from '../../../src/attempt/telemetry.js';
import type { AttemptEndReport } from '../../../src/commands/shared.js';
import { storyAttempt, storyStep } from '../../../src/db/tables/progression.js';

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

const attemptContext: AttemptContext = {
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

const usageCall = (values: Values) =>
  rowOf(usageAttempt, {
    attemptKey: 'key',
    source: 'openrouter',
    provider: 'openai',
    item: 'openai/gpt-4o-mini',
    amountMicrousd: '100',
    ...values,
  });

interface World {
  /** The attempt's row; absent for an attempt that is gone. */
  readonly attempt?: Values;
  readonly kind?: 'opening' | 'continuation';
  readonly calls?: readonly Values[];
  readonly unknownTool?: boolean;
  /** A model call possibly sent whose spend Usage does not know. */
  readonly openCall?: boolean;
  /** Overrides of the closed Usage operation; null when it is missing. */
  readonly operation?: Values | null;
  /** Answered instead of taking Usage's lock. */
  readonly lockError?: Error;
}

/** What the case holds beyond an ordinary attempt; each of it must be asked. */
function factsOf(world: World): ExpectedStatement[] {
  const facts: ExpectedStatement[] = [];
  if (world.lockError !== undefined) {
    facts.push({
      statement: 'pg_advisory_xact_lock',
      answer: world.lockError,
    });
  }
  if (world.unknownTool === true) {
    facts.push({
      statement: 'select "effect_key" from "story_tool_call"',
      values: [ATTEMPT, 'unknown'],
      answer: [{ effect_key: 'k' }],
    });
  }
  if (world.openCall === true) {
    const call = rowOf(modelCall, {
      operationId: OPERATION,
      scopeId: STORY,
      ordinal: 1,
      reservationKey: 'key',
      state: 'held',
    });
    facts.push({
      statement: 'from "model_call" where "model_call"."operation_id" = $1',
      values: [OPERATION],
      answer: storedRows([call]),
    });
  }
  if (world.calls !== undefined) {
    facts.push({
      statement: 'where "usage_attempt"."operation_id" = $1 order by',
      values: [OPERATION],
      answer: storedRows(world.calls),
    });
  }
  return facts;
}

const prefixed = (prefix: string, row: Values): Values =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [`${prefix}_${key}`, value]),
  );

function configOf(world: World, ended?: (report: AttemptEndReport) => unknown) {
  const attempt = {
    id: ATTEMPT,
    stepId: STEP,
    storyId: STORY,
    operationId: OPERATION,
    executionRef: 'exec',
    ...world.attempt,
  };
  const operation = {
    id: OPERATION,
    mode: 'scripted',
    execution: 'exec',
    closedAt: NOW,
    outcome: 'failed',
    ...world.operation,
  };
  const present = (row: Values) => (world.attempt === undefined ? [] : [row]);
  const operations =
    world.operation === null ? [] : [rowOf(usageOperation, operation)];
  // What each report or close reads differs, so the shared rows are optional; the facts a case
  // gives beyond them are not.
  const background: ExpectedStatement[] = [
    { statement: 'lock_timeout', answer: [{ previous: '0' }] },
    { statement: 'pg_advisory_xact_lock' },
    { statement: 'delete from "story_tool_call"', values: [ATTEMPT] },
    { statement: 'from "story_tool_call"', values: [ATTEMPT, 'unknown'] },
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
      statement: 'from "usage_operation" where "usage_operation"."id" = $1',
      values: [OPERATION],
      answer: storedRows(
        operations.map((row) => ({ ...row, '"deadline" <= now()': false })),
      ),
    },
    {
      statement: 'select coalesce(sum(',
      values: [OPERATION],
      answer: [{ total: '0' }],
    },
    // The operation's calls, attempts, flags, settlements and allocations: none.
    ...[
      'from "model_call" where "model_call"."operation_id" = $1',
      'from "usage_attempt" where "usage_attempt"."operation_id" = $1',
      'from "usage_attempt" inner join "usage_operation"',
      'from "usage_flag" inner join "usage_attempt"',
      'from "usage_settlement" inner join "usage_attempt"',
      'from "usage_allocation" where "usage_allocation"."operation_id" = $1',
    ].map((statement) => ({ statement, values: [OPERATION] })),
  ];
  const { db, statements } = scriptedDatabase([
    ...factsOf(world),
    ...background.map((statement) => ({ ...statement, optional: true })),
  ]);
  return {
    statements,
    config: {
      db,
      clock: () => new Date(NOW),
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

function onlySpan() {
  const [span, ...rest] = exporter.getFinishedSpans();
  assert.ok(span !== undefined, 'no span');
  assert.equal(rest.length, 0);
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
      await traceRun(attemptContext, () => Promise.resolve(end)),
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
    await traceRun(attemptContext, () =>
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
      traceRun(attemptContext, () => Promise.reject(error)),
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
    await traceTool(attemptContext, invocation, true, () =>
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
    await traceTool(attemptContext, invocation, false, () =>
      Promise.resolve({ kind: 'ok', output: 'secret' }),
    );
    const { name, attributes, status } = onlySpan();
    assert.equal(name, 'execute_tool unknown');
    assert.equal(attributes['offscreen.tool.outcome'], 'ok');
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-223 a tool that throws leaves an unknown outcome', async () => {
    await assert.rejects(
      traceTool(attemptContext, invocation, true, () =>
        Promise.reject(new Error('lost')),
      ),
      /lost/,
    );
    assert.equal(onlySpan().attributes['offscreen.tool.outcome'], 'unknown');
  });

  it('SP-226 a call refused without being invoked is a span with its code', () => {
    traceRefused(
      attemptContext,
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

describe('the report of an end', () => {
  const calls = [
    usageCall({
      id: 'a',
      state: 'settled',
      costMicrousd: '1500',
      measurements: { input_tokens: 100, output_tokens: 20 },
    }),
    usageCall({ id: 'b', state: 'authorized' }),
    usageCall({ id: 'c', state: 'released' }),
  ];

  it('SP-224 SP-227 a held attempt reports its totals, counting only calls possibly sent', async () => {
    const { config, reports } = reported({
      attempt: { state: 'running' },
      calls,
    });
    await holdAttempt(config, ATTEMPT, 'unknown_model_outcome', {
      toolCalls: 5,
      refusedCalls: 1,
    });
    assert.deepEqual(reports, [
      {
        storyId: STORY,
        attemptId: ATTEMPT,
        stepKind: 'opening',
        mode: 'scripted',
        outcome: 'held',
        reason: 'unknown_model_outcome',
        modelCalls: 2,
        inputTokens: 100,
        outputTokens: 20,
        costUsd: 0.0015,
        costUnknownCalls: 1,
        toolCalls: 5,
        refusedCalls: 1,
      },
    ]);
  });

  it('SP-224 a failure reports the reason on record: cancelled when cancellation was asked', async () => {
    const { config, reports } = reported({
      attempt: { state: 'running', cancelRequestedAt: new Date(NOW) },
    });
    assert.deepEqual(await failAttempt(config, attemptContext, 'deadline'), {
      reason: 'cancelled',
    });
    assert.deepEqual(
      reports.map(({ outcome, reason }) => [outcome, reason]),
      [['failed', 'cancelled']],
    );

    const plain = reported({ attempt: { state: 'running' } });
    await failAttempt(plain.config, attemptContext, 'deadline');
    assert.deepEqual(
      plain.reports.map(({ reason }) => reason),
      ['deadline'],
    );
  });

  it('SP-224 an attempt erasure already failed reports the reason it holds and is not written again', async () => {
    const { config, reports, statements } = reported({
      attempt: { state: 'failed', failureReason: 'cancelled' },
    });
    await failAttempt(config, attemptContext, 'deadline');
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
    await reportAttemptEnd(config, ATTEMPT, { outcome: 'published' });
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
      failAttempt(refused.config, attemptContext, 'deadline'),
      /failed close refused: denied/,
    );
    const lockError = Object.assign(new Error('lock timeout'), {
      code: '55P03',
      severity: 'ERROR',
    });
    const busy = reported({ attempt, lockError });
    await assert.rejects(
      failAttempt(busy.config, attemptContext, 'deadline'),
      /the failure was not recorded: denied/,
    );
    assert.deepEqual([...refused.reports, ...busy.reports], []);
  });

  it('SP-182 an attempt whose operation cannot be read gets no report and no error', async () => {
    const { config, reports } = reported({
      attempt: { state: 'published' },
      operation: null,
    });
    await reportAttemptEnd(config, ATTEMPT, { outcome: 'published' });
    assert.deepEqual(reports, []);
  });

  it('SP-224 an attempt that already ended elsewhere is not reported again', async () => {
    const { config, reports } = reported({ attempt: { state: 'published' } });
    assert.equal(
      await failAttempt(config, attemptContext, 'deadline'),
      'other',
    );
    assert.deepEqual(reports, []);
  });

  it('SP-224 an attempt that is gone, or a host that wants no report, gets none', async () => {
    const { config, reports } = reported({});
    await reportAttemptEnd(config, ATTEMPT, { outcome: 'published' });
    assert.deepEqual(reports, []);

    const silent = configOf({ attempt: { state: 'published' } });
    await reportAttemptEnd(silent.config, ATTEMPT, { outcome: 'published' });
    assert.deepEqual(silent.statements, []);
  });

  it('SP-182 a failing report changes nothing', async () => {
    const { config } = configOf({ attempt: { state: 'running' } }, () =>
      Promise.reject(new Error('sink down')),
    );
    await holdAttempt(config, ATTEMPT, 'unknown_tool_effect');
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
    const report = reportAttemptEnd(config, ATTEMPT, {
      outcome: 'published',
    }).then(() => {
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

it('SP-112 SP-115 a tool effect still unknown after the unapplied ones are removed keeps the attempt held', async () => {
  const { config, statements } = configOf({ attempt: {}, unknownTool: true });
  assert.equal(
    await unknownOutcomeOf(config, attemptContext),
    'unknown_tool_effect',
  );
  assert.match(statements[0]?.text ?? '', /^delete from "story_tool_call"/);
});

it('SP-115 an attempt with no unknown effect and no open model call has no unknown outcome', async () => {
  const { config } = configOf({ attempt: {} });
  assert.equal(await unknownOutcomeOf(config, attemptContext), undefined);
});

it('SP-115 a model call whose spend is not known keeps the attempt held', async () => {
  const { config } = configOf({ attempt: {}, openCall: true });
  assert.equal(
    await unknownOutcomeOf(config, attemptContext),
    'unknown_model_outcome',
  );
});
