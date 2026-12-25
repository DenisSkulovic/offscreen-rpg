import { expect, test } from 'vitest';
import * as given from '../../../test/fixtures/invocation.js';
import { answer, CAPS, sse } from '../../../test/fixtures/provider.js';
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
  for (;;) {
    const next = await reader.read();
    if (next.done) {
      break;
    }
    types.push(next.value.type);
  }
  return { toolInputState, types };
}

test('MOD-101 inputs written at the same time are each put together', async () => {
  const { toolInputState } = await readReply(
    given.inputChunk('{"id":', { index: 0, name: 'read_record' }),
    given.inputChunk('{"text":', { index: 1, name: 'write_note' }),
    given.inputChunk('"a"}', { index: 0 }),
    given.inputChunk('"b"}', { index: 1, finish: 'tool_calls' }),
  );

  expect(toolInputState.hasCutOff()).toBe(false);
});

test('MOD-101 one input cut off among whole ones is told', async () => {
  const { toolInputState } = await readReply(
    given.inputChunk('{"id":"a"}', { index: 0, name: 'read_record' }),
    given.inputChunk('{"text":', {
      index: 1,
      name: 'write_note',
      finish: 'tool_calls',
    }),
  );

  expect(toolInputState.hasCutOff()).toBe(true);
});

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
