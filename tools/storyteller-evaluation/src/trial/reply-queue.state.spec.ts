import { createHash } from 'node:crypto';

import { expect, test } from 'vitest';

import { makeAnswer } from '../../test/fixtures/playable-case.js';
import { ReplyQueueState } from './reply-queue.state.js';

const WIRE = new TextEncoder().encode('request');

/** A queue with one reply for each of these tools. */
function setup({ tools }: { readonly tools: readonly string[] }) {
  const replyQueueState = new ReplyQueueState();
  replyQueueState.load(
    tools.map((name) => ({ calls: [{ name, input: { path: 'Bell.md' } }] })),
  );
  return { replyQueueState };
}

test('EVL-24 each request gets the next reply of the step, under an id of its own', async () => {
  const { replyQueueState } = setup({ tools: ['read_file', 'submit'] });

  const replies = await Promise.all([
    replyQueueState.script(WIRE),
    replyQueueState.script(WIRE),
  ]);

  expect(
    replies.map(({ headers }) => headers.get('x-generation-id')),
  ).toStrictEqual(['gen-1', 'gen-2']);
  expect(await replies[0].text()).toContain('"name":"read_file"');
  expect(await replies[1].text()).toContain('"name":"submit"');
  expect(replyQueueState.left).toBe(0);
  expect(replyQueueState.hasRunOut).toBe(false);
});

test('EVL-25 a request beyond the last reply is refused, and the queue has run out', async () => {
  const { replyQueueState } = setup({ tools: [] });

  const { status } = await replyQueueState.script(WIRE);

  expect(status).toBe(400);
  expect(replyQueueState.hasRunOut).toBe(true);
});

test('EVL-54 the replies that nobody asked for are counted', async () => {
  const { replyQueueState } = setup({ tools: ['read_file', 'submit'] });

  await replyQueueState.script(WIRE);

  expect(replyQueueState.left).toBe(1);
});

test('EVL-45 EVL-46 the queue keeps the digest of every request and the replies of the step that were given', async () => {
  const { replyQueueState } = setup({ tools: ['read_file', 'submit'] });

  await replyQueueState.script(WIRE);

  expect(replyQueueState.requests).toStrictEqual([
    createHash('sha256').update('request').digest('hex'),
  ]);
  expect(replyQueueState.given).toMatchObject([
    { calls: [{ name: 'read_file' }] },
  ]);
});

const DIGEST = createHash('sha256').update('request').digest('hex');
const REPLY = { calls: [{ name: 'submit', input: {} }] };

test('EVL-73 only the answers to the measured steps are kept, in order', () => {
  const replyQueueState = new ReplyQueueState();

  replyQueueState.record(makeAnswer('1'.repeat(64)));
  replyQueueState.load([REPLY], true);
  replyQueueState.record(makeAnswer('2'.repeat(64)));
  replyQueueState.record(makeAnswer('3'.repeat(64)));
  replyQueueState.load([REPLY]);
  replyQueueState.record(makeAnswer('4'.repeat(64)));

  expect(replyQueueState.answers).toStrictEqual([
    makeAnswer('2'.repeat(64)),
    makeAnswer('3'.repeat(64)),
  ]);
});

test('EVL-78 a measured step is answered from the recording, and the history from the case', async () => {
  const replyQueueState = new ReplyQueueState([makeAnswer(DIGEST)]);
  replyQueueState.load([REPLY]);
  const history = await replyQueueState.script(WIRE);

  replyQueueState.load([REPLY], true);
  const measured = await replyQueueState.script(WIRE);

  expect(await history.text()).toContain('"name":"submit"');
  expect(await measured.text()).toBe(makeAnswer().body);
  expect(replyQueueState.given).toStrictEqual([]);
  expect(replyQueueState.left).toBe(0);
  expect(replyQueueState.hasRunOut).toBe(false);
  expect(replyQueueState.unused).toBe(0);
  expect(replyQueueState.requests).toStrictEqual([DIGEST, DIGEST]);
});

test('EVL-80 EVL-81 a request that no answer fits is kept as missed, and the answer as unused', () => {
  const replyQueueState = new ReplyQueueState([makeAnswer()]);
  replyQueueState.load([REPLY], true);

  expect(() => replyQueueState.script(WIRE)).toThrow(DIGEST);

  expect(replyQueueState.missed).toBe(DIGEST);
  expect(replyQueueState.unused).toBe(1);
});
