// Specification tests of what validation makes of one native result (MOD-12 to MOD-15, MOD-18). Native results the
// AI SDK adapter does not produce at the pinned version are given here, since a step must never accept them.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  responseMessage,
  call,
  native,
  part,
  proposal,
  reply,
  text,
  type NativeOk,
} from '../../../test/fixtures/native.js';
import { readResult } from './classify.rules.js';
import type { StepShape } from './step-result.types.js';

const tools: StepShape = { finalOnly: false, terminal: 'text' };
const final: StepShape = { finalOnly: true, terminal: 'text' };
const object: StepShape = { finalOnly: true, terminal: 'object' };

const verdictOf = (result: NativeOk, shape = tools) =>
  readResult(shape, { threw: false, native: result }).verdict;
const rejected = (code: string, outcome = 'failed') => ({
  kind: 'rejected',
  outcome,
  code,
});

test('MOD-12: stop with text is an answer joining the text parts, carrying the native messages', () => {
  const result = text('a', {
    content: [
      { type: 'reasoning', text: 'r' },
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ],
  });
  assert.deepEqual(verdictOf(result), {
    kind: 'accepted',
    observation: {
      kind: 'answer',
      text: 'ab',
      responseMessages: result.responseMessages,
    },
  });
});

test('MOD-12 MOD-51 MOD-52: an object step answers with the parsed object, and fails without one', () => {
  const result = text('{}', { object: null });
  assert.deepEqual(verdictOf(result, object), {
    kind: 'accepted',
    observation: {
      kind: 'answer',
      object: null,
      responseMessages: result.responseMessages,
    },
  });
  assert.deepEqual(verdictOf(text('x'), object), rejected('object-missing'));
});

test('MOD-13: tool calls are proposals in native order with the native response messages', () => {
  const result = proposal([
    call(),
    call({ toolCallId: 'c2', toolName: 'write', input: [1, null] }),
  ]);
  assert.deepEqual(verdictOf(result), {
    kind: 'accepted',
    observation: {
      kind: 'proposals',
      calls: [
        { toolCallId: 'c1', toolName: 'read', input: { id: 'a' } },
        { toolCallId: 'c2', toolName: 'write', input: [1, null] },
      ],
      responseMessages: result.responseMessages,
    },
  });
});

/** A call the native layer refused and answered itself. */
const refusedByNative = (input: unknown, errors = 1) =>
  proposal([call({ invalid: true, dynamic: true, input })], {
    content: [
      part(),
      ...Array.from({ length: errors }, () => ({ type: 'tool-error' })),
    ],
    responseMessages: [...reply(part()), responseMessage({ role: 'tool' })],
  });

test('MOD-13 MOD-54: a call the native layer refused is reported as the supplier sent it, without the native reply', () => {
  const verdict = verdictOf(refusedByNative({ id: 1 }));
  assert.deepEqual(verdict, {
    kind: 'accepted',
    observation: {
      kind: 'proposals',
      calls: [{ toolCallId: 'c1', toolName: 'read', input: { id: 1 } }],
      responseMessages: reply(part()),
    },
  });
});

test('MOD-13 MOD-53: a refused call whose input never parsed, or without exactly its native error, is not rewritten', () => {
  for (const result of [refusedByNative('{'), refusedByNative({}, 2)]) {
    assert.deepEqual(verdictOf(result), rejected('unsupported-content'));
  }
});

const malformedCalls = {
  'no calls': [proposal([]), 'no-tool-calls'],
  'an empty call id': [proposal([call({ toolCallId: '' })]), 'invalid-call'],
  'a call id that is no text': [
    proposal([Object.assign(call(), { toolCallId: 7 })], {
      responseMessages: reply(part()),
    }),
    'invalid-call',
  ],
  'a repeated call id': [proposal([call(), call()]), 'duplicate-call-id'],
  'no tool name': [
    proposal([Object.assign(call(), { toolName: undefined })]),
    'invalid-call',
  ],
  'input that is not JSON': [
    proposal([call({ input: { f: () => 1 } })]),
    'invalid-input',
  ],
  'an invalid call without the native refusal': [
    proposal([call({ invalid: true })]),
    'invalid-input',
  ],
  'a dynamic call': [proposal([call({ dynamic: true })]), 'invalid-input'],
  'response messages that name another call': [
    proposal([call()], { responseMessages: reply(part({ toolCallId: 'c2' })) }),
    'response-mismatch',
  ],
  'response messages that name another tool': [
    proposal([call()], { responseMessages: reply(part({ toolName: 'w' })) }),
    'response-mismatch',
  ],
  'fewer replies than calls': [
    proposal([call()], { responseMessages: [] }),
    'response-mismatch',
  ],
  'fewer content calls than calls': [
    proposal([call()], { content: [] }),
    'response-mismatch',
  ],
} as const;
for (const [name, [result, code]] of Object.entries(malformedCalls)) {
  test(`MOD-13 MOD-53: proposals with ${name} fail the step`, () => {
    assert.deepEqual(verdictOf(result), rejected(code));
  });
}

test('MOD-13 MOD-55: a call, or a tool-calls finish, in a step without tools is refused', () => {
  for (const result of [
    proposal(),
    proposal([]),
    text('x', { toolCalls: [call()] }),
  ]) {
    assert.deepEqual(
      verdictOf(result, final),
      rejected('final-only-proposal', 'refused'),
    );
  }
});

const unsupported = {
  'an unnamed finish': [
    text('x', { finishReason: 'other' }),
    'unexpected-finish',
  ],
  'a length finish': [
    text('x', { finishReason: 'length' }),
    'unexpected-finish',
  ],
  'an empty answer': [text(''), 'empty-answer'],
  'no content': [native(), 'empty-answer'],
  'calls on stop': [text('x', { toolCalls: [call()] }), 'calls-on-stop'],
  'a reply call on stop': [
    text('x', { responseMessages: reply(part()) }),
    'calls-on-stop',
  ],
  'a content call on stop': [text('x', { content: [part()] }), 'calls-on-stop'],
  'a tool approval': [
    proposal([call()], { content: [{ type: 'tool-approval-request' }] }),
    'unsupported-content',
  ],
  'a tool result': [
    proposal([call()], { content: [{ type: 'tool-result' }] }),
    'unsupported-content',
  ],
  'a file': [text('x', { content: [{ type: 'file' }] }), 'unsupported-content'],
  'a tool result message': [
    proposal([call()], {
      responseMessages: [...reply(part()), responseMessage({ role: 'tool' })],
    }),
    'unsupported-response',
  ],
  'continuation state': [
    text('x', {
      responseMessages: reply({ type: 'reasoning', text: 'r' }),
    }),
    'unsupported-continuation-state',
  ],
  'an uncorroborated marker': [
    proposal([call()], {
      responseMessages: reply({
        ...part(),
        providerOptions: { openrouter: { reasoning_details: [] } },
      }),
    }),
    'unsupported-continuation-state',
  ],
} as const;
for (const [name, [result, code]] of Object.entries(unsupported)) {
  test(`MOD-14: ${name} fails the step`, () => {
    assert.deepEqual(verdictOf(result), rejected(code));
  });
}

test('MOD-18: a failed native call is an error, transient or not, keeping what was observed', () => {
  for (const [transient, code] of [
    [true, 'transient'],
    [false, 'native-error'],
  ] as const) {
    const read = readResult(tools, {
      threw: false,
      native: {
        kind: 'error',
        transient,
        quantity: { state: 'absent' },
        cost: { state: 'known', value: '1' },
        cleanup: 'confirmed',
      },
    });
    assert.deepEqual(read, {
      verdict: { kind: 'error', code },
      quantity: { state: 'absent' },
      cost: { state: 'known', value: '1' },
      cleanup: 'confirmed',
    });
  }
});

const unresolved = (code: string) => ({
  verdict: { kind: 'unknown', code },
  quantity: { state: 'unresolved' },
  cost: { state: 'unresolved' },
  cleanup: 'unconfirmed',
});

test('MOD-18: a hung or thrown native call, or a result that cannot be read, is unknown and unresolved', () => {
  assert.deepEqual(readResult(tools, 'hung'), unresolved('native-hung'));
  assert.deepEqual(
    readResult(tools, { threw: true }),
    unresolved('native-threw'),
  );
  const unreadable = [
    null,
    Object.assign(text('x'), { content: 'no' }),
    Object.assign(text('x'), { toolCalls: 'no' }),
    Object.assign(text('x'), { responseMessages: 'no' }),
    Object.defineProperty(text('x'), 'toolCalls', {
      get() {
        throw new Error('getter');
      },
    }),
  ];
  for (const result of unreadable) {
    const read: unknown = Reflect.apply(readResult, undefined, [
      tools,
      { threw: false, native: result },
    ]);
    assert.deepEqual(read, unresolved('native-malformed'));
  }
});

test('MOD-18: a cleanup that is not stated as confirmed is unconfirmed', () => {
  const read: unknown = Reflect.apply(readResult, undefined, [
    tools,
    {
      threw: false,
      native: Object.assign(text('x'), { cleanup: 'maybe' }),
    },
  ]);
  assert.deepEqual(read, {
    verdict: verdictOf(text('x')),
    quantity: { state: 'known', value: 5 },
    cost: { state: 'absent' },
    cleanup: 'unconfirmed',
  });
});
