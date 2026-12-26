// Specification: the span of one tool call that ran, SP-223 and SP-225. A real OpenTelemetry SDK
// provider collects it. The spans of refused calls are proved in attempt-trace.state.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'vitest';
import { SpanStatusCode } from '@opentelemetry/api';
import { ToolSpanState } from './tool-span.state.js';
import {
  exporter,
  runningAttempt,
  onlySpan,
  IDENTITY,
} from '../../../../test/fixtures/run-spans.js';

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
  it('SP-325 SP-225 carries the tool, its ordinal and a bounded refusal code, never its input or detail', async () => {
    await new ToolSpanState(runningAttempt).traceTool(invocation, true, () =>
      Promise.resolve({
        outcome: {
          kind: 'recoverable',
          code: 'input-too-large',
          detail: 'secret-place.md is too large',
        },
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

  it('SP-326 SP-325 a success is no error, and a tool the agent does not have is named unknown', async () => {
    await new ToolSpanState(runningAttempt).traceTool(invocation, false, () =>
      Promise.resolve({ outcome: { kind: 'ok', output: 'secret' } }),
    );
    const { name, attributes, status } = onlySpan();
    assert.equal(name, 'execute_tool unknown');
    assert.equal(attributes['offscreen.tool.outcome'], 'ok');
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-325 a tool that throws leaves an unknown outcome', async () => {
    await assert.rejects(
      new ToolSpanState(runningAttempt).traceTool(invocation, true, () =>
        Promise.reject(new Error('lost')),
      ),
      /lost/,
    );
    assert.equal(onlySpan().attributes['offscreen.tool.outcome'], 'unknown');
  });
});
