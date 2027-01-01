import { expect, test } from 'vitest';
import { recordedAnswerSchema } from './recorded-answer.schema.js';

const ANSWER = {
  format: 1,
  requestSha256: 'a'.repeat(64),
  supplier: 'openrouter',
  effectId: 'gen-1',
  body: 'data: [DONE]\n\n',
};

test('MOD-209 a recorded answer of this format is read as it is', () => {
  expect(recordedAnswerSchema.parse(ANSWER)).toStrictEqual(ANSWER);
});

test.each([
  { id: 'an unknown field', changes: { headers: {} } },
  { id: 'another format', changes: { format: 2 } },
  { id: 'a supplier that no transport names', changes: { supplier: 'x' } },
])('MOD-209 a recorded answer with $id is refused', ({ changes }) => {
  const read = recordedAnswerSchema.safeParse({ ...ANSWER, ...changes });

  expect(read.success).toBe(false);
});
