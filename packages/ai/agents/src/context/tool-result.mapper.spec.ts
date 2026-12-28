// Specification of the tool message of one batch (AGT-15, AGT-96).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { read } from '../../test/fixtures/turn.js';
import { CONTEXT_CAPS } from './model-context.rules.js';
import { toolResultMessage } from './tool-result.mapper.js';

/** The value of the one result of a refusal with `code`. */
function refused(code: string, detail?: string): unknown {
  const message = toolResultMessage(
    [read('c1')],
    [
      {
        kind: 'recoverable',
        code,
        ...(detail === undefined ? {} : { detail }),
      },
    ],
    CONTEXT_CAPS,
  );
  assert.ok(typeof message !== 'string');
  const [part] = message.content;
  assert.ok(part?.type === 'tool-result');
  assert.ok(part.output.type === 'error-json');
  return part.output.value;
}

test('AGT-15 AGT-96 a batch becomes one tool message with a result per call in proposal order', () => {
  const message = toolResultMessage(
    [read('c1'), read('c2')],
    [
      { kind: 'ok', output: { text: 'alpha' } },
      { kind: 'recoverable', code: 'x', detail: 'B' },
    ],
    CONTEXT_CAPS,
  );
  assert.deepEqual(message, {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'read_doc',
        output: { type: 'json', value: { text: 'alpha' } },
      },
      {
        type: 'tool-result',
        toolCallId: 'c2',
        toolName: 'read_doc',
        output: { type: 'error-json', value: { code: 'x', detail: 'B' } },
      },
    ],
  });
});

test('AGT-96 a refusal Agents itself gives says what to do', () => {
  const codes = [
    'invalid-input',
    'input-too-large',
    'unknown-tool',
    'tool-not-offered',
    'call-id-repeated',
    'too-many-calls',
    'tool-limit',
    'file-not-found',
    'directory-not-found',
    'file-exists',
    'is-directory',
    'not-directory',
    'directory-not-empty',
    'read-required',
    'stale-file',
    'read-only',
    'not-applied',
    'invalid-pattern',
  ];
  for (const code of codes) {
    const value = refused(code);
    assert.ok(value !== null && typeof value === 'object');
    assert.ok(String(Reflect.get(value, 'message')).length > 20, code);
  }
});

test("AGT-96 a consumer's own code keeps its code and detail and gets no sentence", () => {
  assert.deepEqual(refused('too-short', 'one more line'), {
    code: 'too-short',
    detail: 'one more line',
  });
  assert.deepEqual(refused('constructor'), { code: 'constructor' });
});

test('AGT-24 an output over a JSON cap rejects the whole message as a limit', () => {
  assert.equal(
    toolResultMessage([read('c1')], [{ kind: 'ok', output: [1, 2] }], {
      ...CONTEXT_CAPS,
      jsonNodes: 2,
    }),
    'limit',
  );
});

test('AGT-15 fewer results than calls is a fault, not a rejection', () => {
  assert.throws(
    () => toolResultMessage([read('c1')], [], CONTEXT_CAPS),
    TypeError,
  );
});
