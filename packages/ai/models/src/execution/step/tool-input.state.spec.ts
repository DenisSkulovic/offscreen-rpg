import { expect, test } from 'vitest';
import * as given from '../../../test/fixtures/invocation.js';
import {
  answer,
  CAPS,
  chunk,
  sse,
  USAGE,
} from '../../../test/fixtures/provider.js';
import { providerClient, stepRequest } from '../../../test/fixtures/step.js';
import { StreamGuardState } from './stream-guard.state.js';
import { ToolInputState } from './tool-input.state.js';

/** Reads one reply of the provider through the real adapter: its parts, and what was kept of its inputs. */
async function readReply(...frames: ReturnType<typeof given.inputChunk>[]) {
  answer(() => sse(frames));
  const toolInputState = new ToolInputState();
  const reader = providerClient().openStream(
    stepRequest(),
    { consume: () => true, onEffectId: () => undefined },
    new StreamGuardState(CAPS),
    { inputs: toolInputState, onError: () => undefined },
  );
  const types: string[] = [];
  const ids: string[] = [];
  for (;;) {
    const next = await reader.read();
    if (next.done) {
      break;
    }
    types.push(next.value.type);
    if (next.value.type === 'tool-call') {
      ids.push(next.value.toolCallId);
    }
  }
  return { toolInputState, types, ids };
}

test('MOD-175 inputs written at the same time are each put together', async () => {
  const { toolInputState } = await readReply(
    given.inputChunk('{"id":', { index: 0, name: 'read_record' }),
    given.inputChunk('{"text":', { index: 1, name: 'write_note' }),
    given.inputChunk('"a"}', { index: 0 }),
    given.inputChunk('"b"}', { index: 1, finish: 'tool_calls' }),
  );

  expect(toolInputState.hasOtherCalls()).toBe(false);
});

test('MOD-175 one input cut off among whole ones is told', async () => {
  const { toolInputState } = await readReply(
    given.inputChunk('{"id":"a"}', { index: 0, name: 'read_record' }),
    given.inputChunk('{"text":', {
      index: 1,
      name: 'write_note',
      finish: 'tool_calls',
    }),
  );

  expect(toolInputState.hasOtherCalls()).toBe(true);
});

test('MOD-175 a piece without a place belongs to the last call', async () => {
  const rest = { function: { arguments: '"b"}' } };
  const { toolInputState } = await readReply(
    given.inputChunk('{"text":', { index: 1, name: 'write_note' }),
    chunk({ tool_calls: [rest] }, 'tool_calls', { usage: USAGE }),
  );

  expect(toolInputState.hasOtherCalls()).toBe(false);
});

test.each([
  { ids: 'no id', id: undefined },
  { ids: 'an id already used', id: 'call-0' },
])(
  'MOD-174 a call with $ids is handed over under an id of its own',
  async ({ id }) => {
    const second = {
      index: 1,
      ...(id !== undefined && { id }),
      type: 'function',
      function: { name: 'write_note', arguments: '{"text":"b"}' },
    };
    const { ids, toolInputState } = await readReply(
      given.inputChunk('{"id":"a"}', { index: 0, name: 'read_record' }),
      chunk({ tool_calls: [second] }, 'tool_calls', { usage: USAGE }),
    );

    expect(ids).toHaveLength(2);
    expect(ids[1]).toMatch(/./u);
    expect(ids[1]).not.toBe(ids[0]);
    expect(toolInputState.hasOtherCalls()).toBe(false);
  },
);

test.each([
  { first: '', second: '{"text":"b"}', other: 'call-1', others: true },
  { first: '{"id":"a"}', second: '', other: 'call-1', others: true },
  { first: '{"id":', second: '"a"}', other: 'call-0', others: false },
])(
  'MOD-175 the inputs $first and $second at one place, the second as $other, are other calls: $others',
  async ({ first, second, other, others }) => {
    const again = {
      index: 0,
      id: other,
      type: 'function',
      function: { name: 'write_note', arguments: second },
    };

    const { toolInputState } = await readReply(
      given.inputChunk(first, { index: 0, name: 'read_record' }),
      chunk({ tool_calls: [again] }, 'tool_calls', { usage: USAGE }),
    );

    expect(toolInputState.hasOtherCalls()).toBe(others);
  },
);

test('MOD-128 only the input that is whole is ended', async () => {
  const { types } = await readReply(
    given.inputChunk('{"id":"a"}', { index: 0, name: 'read_record' }),
    given.inputChunk('{"text":', {
      index: 1,
      name: 'write_note',
      finish: 'tool_calls',
    }),
  );

  expect(types.filter((type) => type === 'tool-input-start')).toHaveLength(2);
  expect(types.filter((type) => type === 'tool-input-end')).toHaveLength(1);
});
