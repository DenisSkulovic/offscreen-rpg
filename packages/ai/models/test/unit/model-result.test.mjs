import assert from 'node:assert/strict';
import test from 'node:test';

import { storedResultDeliverable } from '../../dist/execution/model-result.js';

const USAGE = Object.freeze({
  inputTokens: 10,
  generatedTokens: 5,
  totalTokens: 15,
  reasoningTokens: null,
  cachedRead: null,
  cachedWrite: null,
  costLexeme: '0.00001',
  chargedMicrousd: '10000',
  calculatedMicrousd: '10000',
});

function terminalResult(overrides = {}) {
  return Object.freeze({
    phase: 'terminal',
    content: Object.freeze([
      Object.freeze({
        type: 'text',
        text: JSON.stringify({ answer: 'ok' }),
        ...(overrides.contentItem ?? {}),
      }),
    ]),
    finishReason: overrides.finishReason ?? 'stop',
    usage: USAGE,
    ...overrides.result,
  });
}

function toolResult(overrides = {}) {
  return Object.freeze({
    phase: 'tool',
    content: Object.freeze([
      Object.freeze({
        type: 'tool-call',
        toolName: 'read_source',
        toolCallId: 'call_abc123',
        input: JSON.stringify({ id: 'src-1' }),
        ...(overrides.contentItem ?? {}),
      }),
    ]),
    finishReason: overrides.finishReason ?? 'tool-calls',
    usage: USAGE,
    ...overrides.result,
  });
}

test('valid terminal answer with stop is deliverable', () => {
  assert.equal(storedResultDeliverable(terminalResult(), 'terminal'), true);
});

test('valid read_source tool call with tool-calls is deliverable', () => {
  assert.equal(storedResultDeliverable(toolResult(), 'tool'), true);
});

test('terminal phase with tool-call content is not deliverable', () => {
  const result = terminalResult({
    contentItem: {
      type: 'tool-call',
      toolName: 'read_source',
      toolCallId: 'call_abc123',
      input: JSON.stringify({ id: 'src-1' }),
    },
  });
  assert.equal(storedResultDeliverable(result, 'terminal'), false);
});

test('tool phase with text content is not deliverable', () => {
  const result = toolResult({
    contentItem: {
      type: 'text',
      text: JSON.stringify({ answer: 'nope' }),
    },
  });
  assert.equal(storedResultDeliverable(result, 'tool'), false);
});

test('correct content with incorrect finish reason is not deliverable', () => {
  assert.equal(
    storedResultDeliverable(terminalResult({ finishReason: 'tool-calls' }), 'terminal'),
    false,
  );
  assert.equal(
    storedResultDeliverable(toolResult({ finishReason: 'stop' }), 'tool'),
    false,
  );
});

test('expected phase mismatch is not deliverable', () => {
  assert.equal(storedResultDeliverable(terminalResult(), 'tool'), false);
  assert.equal(storedResultDeliverable(toolResult(), 'terminal'), false);
});

test('invalid tool name id or arguments is not deliverable', () => {
  assert.equal(
    storedResultDeliverable(toolResult({ contentItem: { toolName: 'other_tool' } }), 'tool'),
    false,
  );
  assert.equal(
    storedResultDeliverable(toolResult({ contentItem: { toolCallId: '' } }), 'tool'),
    false,
  );
  assert.equal(
    storedResultDeliverable(
      toolResult({ contentItem: { input: JSON.stringify({ id: '' }) } }),
      'tool',
    ),
    false,
  );
});

test('malformed terminal answer is not deliverable', () => {
  assert.equal(
    storedResultDeliverable(
      terminalResult({ contentItem: { text: JSON.stringify({ wrong: 'shape' }) } }),
      'terminal',
    ),
    false,
  );
  assert.equal(
    storedResultDeliverable(terminalResult({ contentItem: { text: 'not-json' } }), 'terminal'),
    false,
  );
});