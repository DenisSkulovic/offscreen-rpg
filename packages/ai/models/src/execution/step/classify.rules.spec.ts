import { expect, test } from 'vitest';
import {
  call,
  native,
  part,
  proposal,
  reply,
  responseMessage,
  text,
} from '../../../test/fixtures/native.js';
import type { NativeOk } from '../../../test/fixtures/native.js';
import { readResult } from './classify.rules.js';
import type { ReadResult, StepShape } from './step-result.types.js';

const WITH_TOOLS: StepShape = { finalOnly: false, terminal: 'text' };
const WITHOUT_TOOLS: StepShape = { finalOnly: true, terminal: 'text' };
const WITH_OUTPUT: StepShape = { finalOnly: true, terminal: 'object' };
const MARKER = { openrouter: { reasoning_details: [] } };

function readVerdict(result: NativeOk, shape = WITH_TOOLS) {
  return readResult(shape, { threw: false, native: result }).verdict;
}

/** The reading of a result as a faulty adapter may hand it over. */
function readUntyped(result: unknown): unknown {
  return Reflect.apply(readResult, undefined, [
    WITH_TOOLS,
    { threw: false, native: result },
  ]);
}

function makeRejection(code: string) {
  return { kind: 'rejected', outcome: 'failed', code };
}

const UNSUPPORTED_STATE = makeRejection('unsupported_continuation_state');

function makeUnresolved(code: string) {
  return {
    verdict: { kind: 'unknown', code },
    quantity: { state: 'unresolved' },
    cost: { state: 'unresolved' },
    cleanup: 'unconfirmed',
  };
}

/** A call that the native layer refused, and answered itself with `errors` errors. */
function makeNativeRefusal(
  refused: Parameters<typeof call>[0],
  errors = 1,
): NativeOk {
  return proposal([call({ invalid: true, dynamic: true, ...refused })], {
    content: [
      part(refused),
      ...Array.from({ length: errors }, () => ({ type: 'tool-error' })),
    ],
    responseMessages: [
      ...reply(part(refused)),
      responseMessage({ role: 'tool' }),
    ],
  });
}

test('MOD-12 a stop with text is an answer of the joined text parts, with the native messages', () => {
  const result = text('a', {
    content: [
      { type: 'reasoning', text: 'r' },
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ],
  });

  const verdict = readVerdict(result);

  expect(verdict).toStrictEqual({
    kind: 'accepted',
    observation: {
      kind: 'answer',
      text: 'ab',
      responseMessages: result.responseMessages,
    },
  });
});

test('MOD-51 an answer to an output specification carries the parsed object, also when it is null', () => {
  const result = text('{}', { object: null });

  const verdict = readVerdict(result, WITH_OUTPUT);

  expect(verdict).toStrictEqual({
    kind: 'accepted',
    observation: {
      kind: 'answer',
      object: null,
      responseMessages: result.responseMessages,
    },
  });
});

test('MOD-52 an answer to an output specification without a parsed object fails', () => {
  const verdict = readVerdict(text('x'), WITH_OUTPUT);

  expect(verdict).toStrictEqual(makeRejection('object_missing'));
});

test('MOD-13 MOD-98 MOD-99 tool calls are proposals in the native order, with the native messages', () => {
  const result = proposal([
    call(),
    call({ toolCallId: 'c2', toolName: 'write', input: [1, null] }),
  ]);

  const verdict = readVerdict(result);

  expect(verdict).toStrictEqual({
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

test.each([
  { toolName: 'not_offered', input: { id: 'a' } },
  { toolName: 'read', input: { id: 1 } },
])(
  'MOD-54 MOD-104 the call of $toolName with $input, refused by the native layer, is a proposal as the supplier sent it',
  ({ toolName, input }) => {
    const verdict = readVerdict(makeNativeRefusal({ toolName, input }));

    expect(verdict).toStrictEqual({
      kind: 'accepted',
      observation: {
        kind: 'proposals',
        calls: [{ toolCallId: 'c1', toolName, input }],
        responseMessages: reply(part({ toolName, input })),
      },
    });
  },
);

test('MOD-101 a refused call whose input never parsed fails the step', () => {
  const verdict = readVerdict(makeNativeRefusal({ input: '{' }));

  expect(verdict).toStrictEqual(makeRejection('unsupported_content'));
});

test('MOD-107 a refused call beside an error that is not its own fails the step', () => {
  const verdict = readVerdict(makeNativeRefusal({ input: {} }, 2));

  expect(verdict).toStrictEqual(makeRejection('unsupported_content'));
});

test.each([
  {
    lacking: 'text in its call id',
    code: 'invalid_call',
    result: proposal([call({ toolCallId: '' })]),
  },
  {
    lacking: 'a text as its call id',
    code: 'invalid_call',
    result: proposal([Object.assign(call(), { toolCallId: 7 })], {
      responseMessages: reply(part()),
    }),
  },
  {
    lacking: 'a call id of its own',
    code: 'duplicate_call_id',
    result: proposal([call(), call()]),
  },
])('MOD-53 a proposed call without $lacking fails', ({ result, code }) => {
  const verdict = readVerdict(result);

  expect(verdict).toStrictEqual(makeRejection(code));
});

test.each([{ toolName: undefined }, { toolName: '' }])(
  'MOD-100 a proposed call whose tool name is "$toolName" fails',
  ({ toolName }) => {
    const verdict = readVerdict(
      proposal([Object.assign(call(), { toolName })]),
    );

    expect(verdict).toStrictEqual(makeRejection('invalid_call'));
  },
);

test('MOD-101 a proposed call with a function in its input fails', () => {
  const verdict = readVerdict(proposal([call({ input: { f: () => 1 } })]));

  expect(verdict).toStrictEqual(makeRejection('invalid_input'));
});

test.each([
  { mark: 'invalid', changes: { invalid: true } },
  { mark: 'dynamic', changes: { dynamic: true } },
])('MOD-171 a call only marked $mark fails', ({ changes }) => {
  const verdict = readVerdict(proposal([call(changes)]));

  expect(verdict).toStrictEqual(makeRejection('invalid_input'));
});

test('MOD-102 a tool-calls finish without a call fails', () => {
  const verdict = readVerdict(proposal([]));

  expect(verdict).toStrictEqual(makeRejection('no_tool_calls'));
});

test.each([
  {
    mismatch: 'another call in its messages',
    changes: { responseMessages: reply(part({ toolCallId: 'c2' })) },
  },
  {
    mismatch: 'another tool in its messages',
    changes: { responseMessages: reply(part({ toolName: 'write' })) },
  },
  { mismatch: 'no call in its messages', changes: { responseMessages: [] } },
  {
    mismatch: 'one call more in its messages',
    changes: { responseMessages: reply(part(), part({ toolCallId: 'c2' })) },
  },
  { mismatch: 'no call in its content', changes: { content: [] } },
  {
    mismatch: 'its double for a second call in its messages',
    calls: [call(), call({ toolCallId: 'c2' })],
    changes: { responseMessages: reply(part(), part()) },
  },
])('MOD-103 a proposed call with $mismatch fails', ({ calls, changes }) => {
  const verdict = readVerdict(proposal(calls ?? [call()], changes));

  expect(verdict).toStrictEqual(makeRejection('response_mismatch'));
});

test.each([
  { reply: 'a tool-calls finish with a call', result: proposal() },
  { reply: 'a tool-calls finish without a call', result: proposal([]) },
  { reply: 'a call on stop', result: text('x', { toolCalls: [call()] }) },
])('MOD-55 $reply in a step without tools is refused', ({ result }) => {
  const verdict = readVerdict(result, WITHOUT_TOOLS);

  expect(verdict).toStrictEqual({
    kind: 'rejected',
    outcome: 'refused',
    code: 'final_only_proposal',
  });
});

test.each([
  { finishReason: 'other' },
  { finishReason: 'length' },
  { finishReason: 'content-filter' },
  { finishReason: 'error' },
])('MOD-14 the finish $finishReason fails the step', ({ finishReason }) => {
  const verdict = readVerdict(text('x', { finishReason }));

  expect(verdict).toStrictEqual(makeRejection('unexpected_finish'));
});

test.each([
  { answer: 'empty text', result: text('') },
  { answer: 'no content', result: native() },
])('MOD-105 a stop with $answer fails the step', ({ result }) => {
  const verdict = readVerdict(result);

  expect(verdict).toStrictEqual(makeRejection('empty_answer'));
});

test.each([
  { place: 'the calls', changes: { toolCalls: [call()] } },
  { place: 'the messages', changes: { responseMessages: reply(part()) } },
  { place: 'the content', changes: { content: [part()] } },
])(
  'MOD-106 a stop with a tool call in $place fails the step',
  ({ changes }) => {
    const verdict = readVerdict(text('x', changes));

    expect(verdict).toStrictEqual(makeRejection('calls_on_stop'));
  },
);

test.each([
  { type: 'tool-approval-request' },
  { type: 'tool-result' },
  { type: 'file' },
])('MOD-107 content of the type $type fails the step', ({ type }) => {
  const result = text('x', {
    content: [{ type: 'text', text: 'x' }, { type }],
  });

  const verdict = readVerdict(result);

  expect(verdict).toStrictEqual(makeRejection('unsupported_content'));
});

test('MOD-109 reasoning in the response messages fails the step', () => {
  const responseMessages = reply({ type: 'reasoning', text: 'r' });

  const verdict = readVerdict(text('x', { responseMessages }));

  expect(verdict).toStrictEqual(UNSUPPORTED_STATE);
});

test('MOD-108 a marker the native content does not have fails the step', () => {
  const result = proposal([call()], {
    responseMessages: reply({ ...part(), providerOptions: MARKER }),
  });

  const verdict = readVerdict(result);

  expect(verdict).toStrictEqual(UNSUPPORTED_STATE);
});

test.each([
  { transient: true, code: 'transient' },
  { transient: false, code: 'native_error' },
])(
  'MOD-21 a failed native call is a $code that keeps what was observed',
  ({ transient, code }) => {
    const read = readResult(WITH_TOOLS, {
      threw: false,
      native: {
        kind: 'error',
        transient,
        quantity: { state: 'absent' },
        cost: { state: 'known', value: '1' },
        cleanup: 'confirmed',
      },
    });

    expect(read).toStrictEqual({
      verdict: { kind: 'error', code },
      quantity: { state: 'absent' },
      cost: { state: 'known', value: '1' },
      cleanup: 'confirmed',
    });
  },
);

test.each([
  { ending: 'hangs', sent: 'hung', code: 'native_hung' },
  { ending: 'throws', sent: { threw: true }, code: 'native_threw' },
] as const)(
  'MOD-115 a native call that $ending is unknown and unresolved',
  ({ sent, code }) => {
    const read = readResult(WITH_TOOLS, sent);

    expect(read).toStrictEqual(makeUnresolved(code));
  },
);

test.each([
  { malformed: 'everything', result: null },
  { malformed: 'content', result: { ...text('x'), content: 'no' } },
  { malformed: 'tool calls', result: { ...text('x'), toolCalls: 'no' } },
  { malformed: 'messages', result: { ...text('x'), responseMessages: 'no' } },
  {
    malformed: 'a field that throws',
    result: Object.defineProperty(text('x'), 'toolCalls', {
      get() {
        throw new Error('getter');
      },
    }),
  },
])(
  'MOD-115 a native result malformed in $malformed is unknown and unresolved',
  ({ result }) => {
    const read = readUntyped(result);

    expect(read).toStrictEqual(makeUnresolved('native_malformed'));
  },
);

test('MOD-18 a cleanup that is not stated as confirmed is unconfirmed', () => {
  const result = text('x');

  const read = readUntyped({ ...result, cleanup: 'maybe' });

  expect(read).toStrictEqual({
    verdict: {
      kind: 'accepted',
      observation: {
        kind: 'answer',
        text: 'x',
        responseMessages: result.responseMessages,
      },
    },
    quantity: { state: 'known', value: 5 },
    cost: { state: 'absent' },
    cleanup: 'unconfirmed',
  } satisfies ReadResult);
});
