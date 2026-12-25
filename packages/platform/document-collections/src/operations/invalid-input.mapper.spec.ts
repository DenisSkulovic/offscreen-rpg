import { expect, test } from 'vitest';
import { z } from 'zod';
import { toInvalidInput } from './invalid-input.mapper.js';

const schema = z.strictObject({ a: z.strictObject({ b: z.string() }) });

function refuse(input: unknown): z.ZodError {
  const parsed = schema.safeParse(input);
  expect.assert(!parsed.success);
  return parsed.error;
}

test('DC-83 DC-149 an issue begins with its field and names the rule', () => {
  const error = refuse({ a: { b: 7 } });

  const refusal = toInvalidInput(error);

  expect(refusal).toStrictEqual({
    kind: 'invalid_input',
    issues: [expect.stringMatching(/^a\.b: ./)],
  });
});

test('DC-83 DC-149 an issue of the input as a whole begins with (input) and holds none of its text', () => {
  const error = refuse('secret text');

  const refusal = toInvalidInput(error);

  expect(refusal.issues).toStrictEqual([
    expect.stringMatching(/^\(input\): (?!.*secret)/),
  ]);
});
