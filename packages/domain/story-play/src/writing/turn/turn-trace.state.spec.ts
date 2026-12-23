// Specification: the spans of an attempt and of its tool calls, SP-223 to SP-226. A real
// OpenTelemetry SDK provider collects them. Whole attempts are proved in attempt-telemetry.integration;
// the report of an attempt's end in attempt.service and story-host.client.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { SpanStatusCode } from '@opentelemetry/api';
import { TurnTraceState } from './turn-trace.state.js';
import {
  exporter,
  runningAttempt,
  onlySpan,
  IDENTITY,
} from '../../../test/fixtures/run-spans.js';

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

describe('the span of a tool call', () => {
  it('SP-223 SP-225 carries the tool, its ordinal and a bounded refusal code, never its input or detail', async () => {
    await new TurnTraceState(runningAttempt).traceTool(invocation, true, () =>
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
    await new TurnTraceState(runningAttempt).traceTool(invocation, false, () =>
      Promise.resolve({ kind: 'ok', output: 'secret' }),
    );
    const { name, attributes, status } = onlySpan();
    assert.equal(name, 'execute_tool unknown');
    assert.equal(attributes['offscreen.tool.outcome'], 'ok');
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-223 a tool that throws leaves an unknown outcome', async () => {
    await assert.rejects(
      new TurnTraceState(runningAttempt).traceTool(invocation, true, () =>
        Promise.reject(new Error('lost')),
      ),
      /lost/,
    );
    assert.equal(onlySpan().attributes['offscreen.tool.outcome'], 'unknown');
  });

  it('SP-226 a call refused without being invoked is a span with its code', () => {
    new TurnTraceState(runningAttempt).traceRefused(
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
