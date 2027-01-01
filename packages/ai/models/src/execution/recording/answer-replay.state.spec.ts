import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { ZodError } from 'zod';
import { AnswerReplayState } from './answer-replay.state.js';

const WIRE = new TextEncoder().encode('{"model":"m"}');
const OTHER = new TextEncoder().encode('{"model":"n"}');

function digest(wire: Uint8Array): string {
  return createHash('sha256').update(wire).digest('hex');
}

function makeAnswer(changes: Record<string, unknown> = {}) {
  return {
    format: 1,
    requestSha256: digest(WIRE),
    supplier: 'openrouter',
    body: 'first',
    ...changes,
  };
}

test('MOD-205 a request gets the body and effect id of the answer that names its digest', async () => {
  const replay = new AnswerReplayState([
    makeAnswer({ requestSha256: digest(OTHER), body: 'other' }),
    makeAnswer({ effectId: 'gen-1' }),
  ]);

  const response = await replay.script(WIRE);

  expect([
    response.status,
    response.headers.get('content-type'),
    response.headers.get('x-generation-id'),
    await response.text(),
  ]).toStrictEqual([200, 'text/event-stream', 'gen-1', 'first']);
});

test('MOD-205 an answer without an effect id is given without the header', async () => {
  const replay = new AnswerReplayState([makeAnswer()]);

  const response = await replay.script(WIRE);

  expect(response.headers.has('x-generation-id')).toBe(false);
});

test('MOD-206 MOD-207 MOD-208 equal requests get their answers in order, each once, and one more is missed', async () => {
  const replay = new AnswerReplayState([
    makeAnswer(),
    makeAnswer({ body: 'second' }),
  ]);
  const unusedAtFirst = replay.unused;

  const bodies = [
    await (await replay.script(WIRE)).text(),
    await (await replay.script(WIRE)).text(),
  ];

  expect(bodies).toStrictEqual(['first', 'second']);
  expect(() => replay.script(WIRE)).toThrow(digest(WIRE));
  expect([unusedAtFirst, replay.unused, replay.misses]).toStrictEqual([
    2,
    0,
    [digest(WIRE)],
  ]);
});

test('MOD-207 MOD-208 a request that no answer names is missed, and the answer stays unused', () => {
  const replay = new AnswerReplayState([makeAnswer()]);

  expect(() => replay.script(OTHER)).toThrow(digest(OTHER));
  expect([replay.unused, replay.misses]).toStrictEqual([1, [digest(OTHER)]]);
});

test.each([
  { id: 'a field it does not know', answer: makeAnswer({ headers: {} }) },
  { id: 'another format', answer: makeAnswer({ format: 2 }) },
  { id: 'a digest that is none', answer: makeAnswer({ requestSha256: 'x' }) },
])('MOD-209 an answer with $id is refused at once', ({ answer }) => {
  expect(() => new AnswerReplayState([makeAnswer(), answer])).toThrow(ZodError);
});
