// Specification: a tool that takes text says how much one call may hold, and says it again when a
// call holds more, so that the Storyteller can split the work (SP-230). Database-free.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { bindLocalTool, LocalToolRefusal } from '@offscreen/agents/composition';
import { z } from 'zod';
import {
  refuse,
  withStatedBound,
} from '../../../src/tools/tool-refusal.rules.js';

const BOUND = 'One call takes at most 262144 bytes of input';

const writer = withStatedBound(
  bindLocalTool(
    {
      name: 'write',
      description: '',
      kind: 'read',
      inputSchema: z.strictObject({ text: z.string() }),
      outputSchema: z.object({ kept: z.number() }),
      maxInputBytes: 262_144,
    },
    (input) =>
      input.text === ''
        ? Promise.reject(new LocalToolRefusal('recoverable', 'empty'))
        : Promise.resolve({ kept: input.text.length }),
  ),
);

const write = async (text: string) =>
  (
    await writer.invoke(
      { text },
      { effectKey: 'turn:e0', signal: new AbortController().signal },
    )
  ).outcome;

it('SP-230 a document of many KB is taken, and one over the bound is refused with the bound named', async () => {
  assert.equal((await write('x'.repeat(200_000))).kind, 'ok');
  const refused = await write('x'.repeat(262_144));
  assert.ok(refused.kind === 'recoverable');
  assert.equal(refused.code, 'input-too-large');
  assert.ok(refused.detail?.startsWith(BOUND), refused.detail);
});

it('SP-230 another refusal keeps its own words, and a tool without a description still states the bound', async () => {
  assert.deepEqual(await write(''), { kind: 'recoverable', code: 'empty' });
  const { description } = withStatedBound({
    ...writer,
    definition: { inputSchema: z.object({}) },
  }).definition;
  assert.ok(typeof description === 'string' && description.includes(BOUND));
});

it('SP-57: a Library refusal says what to do', () => {
  for (const code of [
    'not-found',
    'unknown-library',
    'invalid-query',
    'invalid-cursor',
  ]) {
    assert.throws(
      () => refuse(code),
      (error) => {
        const detail: unknown =
          typeof error === 'object' && error !== null
            ? Reflect.get(error, 'detail')
            : undefined;
        return typeof detail === 'string' && detail.length > 20;
      },
      code,
    );
  }
});
