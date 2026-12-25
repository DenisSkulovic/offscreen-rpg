import { expect, test } from 'vitest';
import { part, reply, responseMessage } from '../../../test/fixtures/native.js';
import { collectReplies, isCorroborated } from './continuation.rules.js';
import type { Reply } from './continuation.rules.js';

const MARKER = { openrouter: { reasoning_details: [] } };
const DETAILS = { openrouter: { reasoning_details: [{ type: 'x' }] } };
const MARKED: Reply = { id: 'c1', name: 'read', marked: true };

/** What one response message is read as: its replies, and why it is refused. */
function readMessage(message: unknown) {
  const replies: Reply[] = [];
  const problem = collectReplies(message, replies);
  return { replies, problem };
}

test.each([{ field: 'providerOptions' }, { field: 'providerMetadata' }])(
  'MOD-15 the empty marker as $field of a tool call is read',
  ({ field }) => {
    const message = responseMessage({
      content: [{ ...part(), [field]: MARKER }],
    });

    const read = readMessage(message);

    expect(read).toStrictEqual({ replies: [MARKED], problem: undefined });
  },
);

test('MOD-15 a text part holds no reply, and a call without state is unmarked', () => {
  const message = responseMessage({
    content: [{ type: 'text', text: 'a' }, part()],
  });

  const read = readMessage(message);

  expect(read).toStrictEqual({
    replies: [{ id: 'c1', name: 'read', marked: false }],
    problem: undefined,
  });
});

test('MOD-15 a message of plain text holds no reply', () => {
  const read = readMessage({ role: 'assistant', content: 'a' });

  expect(read).toStrictEqual({ replies: [], problem: undefined });
});

test.each([
  {
    state: 'another provider',
    options: { anthropic: { reasoning_details: [] } },
  },
  {
    state: 'an extra key beside the details',
    options: {
      openrouter: { reasoning_details: [], provider: { order: ['x'] } },
    },
  },
  { state: 'an extra provider', options: { ...MARKER, other: {} } },
  {
    state: 'an extra key without a value',
    options: { ...MARKER, extra: undefined },
  },
  { state: 'a symbol key', options: { ...MARKER, [Symbol('x')]: 1 } },
  { state: 'its own toJSON', options: { ...MARKER, toJSON: () => MARKER } },
  {
    state: 'no prototype',
    options: Object.setPrototypeOf({ ...MARKER }, null) as unknown,
  },
  {
    state: 'details that are no list',
    options: { openrouter: { reasoning_details: {} } },
  },
  { state: 'nonempty details', options: DETAILS },
])('MOD-15 MOD-109 a tool call with $state is refused', ({ options }) => {
  const [message] = reply({ ...part(), providerOptions: options });

  const read = readMessage(message);

  expect(read).toStrictEqual({
    replies: [],
    problem: 'unsupported_continuation_state',
  });
});

test.each([
  {
    place: 'options on a text part',
    message: {
      content: [{ type: 'text', text: 'a', providerOptions: MARKER }],
    },
  },
  {
    place: 'reasoning details on a text part',
    message: {
      content: [{ type: 'text', text: 'x', providerOptions: DETAILS }],
    },
  },
  {
    place: 'metadata on a text part',
    message: {
      content: [{ type: 'text', text: 'a', providerMetadata: MARKER }],
    },
  },
  {
    place: 'options on the message',
    message: { providerOptions: MARKER, content: [part()] },
  },
  {
    place: 'metadata on the message',
    message: { providerMetadata: MARKER, content: [part()] },
  },
  {
    place: 'a reasoning part',
    message: { content: [{ type: 'reasoning', text: 'r' }, part()] },
  },
  {
    place: 'a file part',
    message: { content: [{ type: 'file', data: 'x' }, part()] },
  },
])('MOD-109 a response message with $place is refused', ({ message }) => {
  const read = readMessage(responseMessage(message));

  expect(read).toStrictEqual({
    replies: [],
    problem: 'unsupported_continuation_state',
  });
});

test.each([
  { message: 'x' },
  { message: null },
  { message: { role: 'tool', content: [] } },
])('MOD-170 the response message $message is refused', ({ message }) => {
  const read = readMessage(message);

  expect(read).toStrictEqual({ replies: [], problem: 'unsupported_response' });
});

test.each([
  { content: 'x' },
  { content: null },
  { content: {} },
  { content: { type: 'tool-result' } },
  { content: { type: 'tool-error' } },
  { content: { type: 'tool-approval-request' } },
  { content: { type: 'tool-approval-response' } },
  { content: { type: 'tool-call' } },
  { content: { type: 'tool-call', toolCallId: 1 } },
])('MOD-170 the response part $content is refused', ({ content }) => {
  const read = readMessage(responseMessage({ content: [content] }));

  expect(read).toStrictEqual({ replies: [], problem: 'unsupported_response' });
});

test('MOD-108 a marker that the native content has for the same call is corroborated', () => {
  const content = [{ ...part(), providerMetadata: MARKER }];

  const corroborated = isCorroborated([MARKED], content);

  expect(corroborated).toBe(true);
});

test.each([
  { content: 'no state', native: part() },
  {
    content: 'the marker of another call',
    native: { ...part({ toolCallId: 'c2' }), providerMetadata: MARKER },
  },
  {
    content: 'nonempty details',
    native: { ...part(), providerMetadata: DETAILS },
  },
  {
    content: 'more than the marker',
    native: {
      ...part(),
      providerMetadata: {
        openrouter: { reasoning_details: [], annotations: [] },
      },
    },
  },
])(
  'MOD-108 native content with $content corroborates no marker',
  ({ native }) => {
    const corroborated = isCorroborated([MARKED], [native]);

    expect(corroborated).toBe(false);
  },
);

test('MOD-108 a call without a marker needs no corroboration', () => {
  const corroborated = isCorroborated([{ ...MARKED, marked: false }], []);

  expect(corroborated).toBe(true);
});
