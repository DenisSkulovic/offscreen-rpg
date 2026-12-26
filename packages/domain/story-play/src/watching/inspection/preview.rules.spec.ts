// Specification: how preview pieces are queued, batched and read off their channel (SP-149,
// SP-181).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  appendBounded,
  readPreviewMessage,
  takeConsecutive,
} from './preview.rules.js';
import type { PreviewBatch } from './inspection.types.js';

const piece = (from: number, step = 1): PreviewBatch => ({
  step,
  from,
  to: from,
  text: 'p',
});

it('SP-149 a queue holds 256 pieces and drops the oldest for the next', () => {
  const queue: PreviewBatch[] = [];
  for (let n = 1; n <= 256; n += 1) {
    appendBounded(queue, piece(n));
  }
  assert.equal(queue[0]?.from, 1);
  appendBounded(queue, piece(257));
  assert.equal(queue.length, 256);
  assert.equal(queue.at(0)?.from, 2);
});

it('SP-181 a message of an attempt’s channel is read; a reconnect, another channel and an unreadable message carry nothing', () => {
  const batch = { step: 1, from: 1, to: 1, text: '' };
  const message = JSON.stringify(batch);
  assert.deepEqual(readPreviewMessage(message, 'preview:a1'), {
    attemptId: 'a1',
    batch,
  });
  for (const [given, channel] of [
    [undefined, undefined],
    [undefined, 'preview:a1'],
    [message, 'not-a-preview-channel'],
    [message, 'story:preview:a1'],
    [message, 'preview:a1:more'],
    ['not json', 'preview:a1'],
    ['{"step":1,"from":0,"to":1,"text":""}', 'preview:a1'],
    ['{"from":1,"to":1,"text":""}', 'preview:a1'],
  ] as const) {
    assert.equal(readPreviewMessage(given, channel), undefined);
  }
});

it('SP-251 pieces of two model steps are never one batch, though their numbers follow on', () => {
  const { batch, rest } = takeConsecutive(piece(1), [piece(2, 2)]);
  assert.deepEqual(batch, piece(1));
  assert.deepEqual(rest, [piece(2, 2)]);
});
