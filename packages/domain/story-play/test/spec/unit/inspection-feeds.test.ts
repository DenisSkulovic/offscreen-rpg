// Specification: SP-140 (differences), SP-148 (change stream), SP-149 (preview batches).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createChangeHub } from '../../../src/renewal/inspection/change-hub.js';
import { lineDiff } from '../../../src/renewal/inspection/diff.js';
import {
  createPreviewHub,
  PREVIEW_QUEUE_PIECES,
} from '../../../src/renewal/inspection/preview-hub.js';

const iterate = <T>(feed: AsyncIterable<T>) => feed[Symbol.asyncIterator]();

describe('workspace differences', () => {
  it('SP-140 marks added, removed and unchanged lines against the previous revision', () => {
    assert.deepEqual(lineDiff('a\nb\nc', 'a\nc\nd'), [
      { kind: 'same', line: 'a' },
      { kind: 'removed', line: 'b' },
      { kind: 'same', line: 'c' },
      { kind: 'added', line: 'd' },
    ]);
  });

  it('SP-140 a first revision is all added, and an unchanged one all same', () => {
    assert.deepEqual(lineDiff('', 'x'), [{ kind: 'added', line: 'x' }]);
    assert.deepEqual(lineDiff('x', 'x'), [{ kind: 'same', line: 'x' }]);
  });

  it('SP-140 reports null for a text too long to compare', () => {
    assert.equal(lineDiff('a\n'.repeat(2500), 'b'), null);
  });
});

describe('change stream', () => {
  it('SP-148 delivers a hint for the story it follows, coalesced, and ends on abort', async () => {
    const hub = createChangeHub();
    const controller = new AbortController();
    const hints = iterate(hub.subscribe('s1', controller.signal));
    hub.announce('other');
    hub.announce('s1');
    hub.announce('s1');
    assert.equal((await hints.next()).done, false);
    const next = hints.next();
    controller.abort();
    assert.equal((await next).done, true);
  });

  it('SP-148 a reconnect tells every open stream', async () => {
    const hub = createChangeHub();
    const controller = new AbortController();
    const hints = iterate(hub.subscribe('s1', controller.signal));
    hub.announceAll();
    assert.equal((await hints.next()).done, false);
    controller.abort();
  });
});

describe('preview batches', () => {
  const allow = () => Promise.resolve(true);

  it('SP-149 names the first and last piece of each batch', async () => {
    const hub = createPreviewHub();
    const controller = new AbortController();
    const batches = iterate(hub.subscribe('a', controller.signal, allow));
    await Promise.resolve();
    await hub.sink('a', 'x');
    await hub.sink('a', 'y');
    const first = await batches.next();
    assert.deepEqual(first.value, { from: 1, to: 2, text: 'xy' });
    await hub.sink('a', 'z');
    assert.deepEqual((await batches.next()).value, {
      from: 3,
      to: 3,
      text: 'z',
    });
    controller.abort();
  });

  it('SP-149 a subscriber that lost pieces sees the gap in the numbers', async () => {
    const hub = createPreviewHub();
    const controller = new AbortController();
    const batches = iterate(hub.subscribe('a', controller.signal, allow));
    for (let i = 0; i < PREVIEW_QUEUE_PIECES + 4; i += 1) {
      await hub.sink('a', 'p');
    }
    const result = await batches.next();
    assert.ok(result.done !== true);
    const batch = result.value;
    assert.ok(batch.from > 1);
    assert.equal(batch.to, PREVIEW_QUEUE_PIECES + 4);
    controller.abort();
  });
});
