import { createHash } from 'node:crypto';

import { expect, test } from 'vitest';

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

  const replies = [replyQueueState.script(WIRE), replyQueueState.script(WIRE)];

  expect(
    replies.map(({ headers }) => headers.get('x-generation-id')),
  ).toStrictEqual(['gen-1', 'gen-2']);
  expect(await replies[0]?.text()).toContain('"name":"read_file"');
  expect(await replies[1]?.text()).toContain('"name":"submit"');
  expect(replyQueueState.left).toBe(0);
  expect(replyQueueState.hasRunOut).toBe(false);
});

test('EVL-25 a request beyond the last reply is refused, and the queue has run out', () => {
  const { replyQueueState } = setup({ tools: [] });

  const { status } = replyQueueState.script(WIRE);

  expect(status).toBe(400);
  expect(replyQueueState.hasRunOut).toBe(true);
});

test('EVL-54 the replies that nobody asked for are counted', () => {
  const { replyQueueState } = setup({ tools: ['read_file', 'submit'] });

  replyQueueState.script(WIRE);

  expect(replyQueueState.left).toBe(1);
});

test('EVL-45 EVL-46 the queue keeps the digest of every request and the replies of the step that were given', () => {
  const { replyQueueState } = setup({ tools: ['read_file', 'submit'] });

  replyQueueState.script(WIRE);

  expect(replyQueueState.requests).toStrictEqual([
    createHash('sha256').update('request').digest('hex'),
  ]);
  expect(replyQueueState.given).toMatchObject([
    { calls: [{ name: 'read_file' }] },
  ]);
});
