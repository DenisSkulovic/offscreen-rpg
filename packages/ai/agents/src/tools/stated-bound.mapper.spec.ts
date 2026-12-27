// Specification: a tool that states its input limit says it in its description, and says it again when
// a call holds more, so that the model can split the work (AGT-160, AGT-161).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { bindLocalTool } from '../composition/composition.module.js';
import { LocalToolRefusal } from './invocation.errors.js';
import { withStatedBound } from './stated-bound.mapper.js';

const BOUND = 'One call takes at most 100 bytes of input.';

const binding = bindLocalTool(
  {
    name: 'write',
    description: 'Writes.',
    kind: 'read',
    inputSchema: z.strictObject({ text: z.string() }),
    outputSchema: z.object({ kept: z.number() }),
    maxInputBytes: 100,
  },
  (input) =>
    input.text === ''
      ? Promise.reject(new LocalToolRefusal('recoverable', 'empty'))
      : Promise.resolve({ kept: input.text.length }),
);

const write = async (text: string) =>
  (
    await withStatedBound(binding, 100).invoke(
      { text },
      { effectKey: 'turn:e0', signal: new AbortController().signal },
    )
  ).outcome;

it('AGT-160 the description ends with the limit, with the closing words of the caller where given', () => {
  assert.equal(
    withStatedBound(binding, 100).definition.description,
    `Writes.\n\n${BOUND}`,
  );
  assert.equal(
    withStatedBound(binding, 100, 'name included').definition.description,
    'Writes.\n\nOne call takes at most 100 bytes of input, name included.',
  );
  assert.equal(
    withStatedBound(
      { ...binding, definition: { inputSchema: z.object({}) } },
      100,
    ).definition.description,
    `\n\n${BOUND}`,
  );
});

it('AGT-161 a call over the limit is refused with the same sentence, and every other outcome is kept', async () => {
  const refused = await write('x'.repeat(100));
  assert.ok(refused.kind === 'recoverable');
  assert.equal(refused.code, 'input-too-large');
  assert.equal(refused.detail, BOUND);
  assert.deepEqual(await write(''), { kind: 'recoverable', code: 'empty' });
  assert.equal((await write('x')).kind, 'ok');
});
