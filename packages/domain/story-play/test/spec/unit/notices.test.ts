// Specification: SP-180 incoming change notices reach this process's subscribers.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  receiveNotices,
  type NoticeSource,
} from '../../../src/progress/notices.js';

function fakeCache() {
  let listener:
    ((message: string | null, channel: string | null) => void) | undefined;
  let pattern: string | undefined;
  let released = false;
  const source: NoticeSource = {
    subscribePattern(given, on) {
      pattern = given;
      listener = on;
      return Promise.resolve(() => {
        released = true;
        return Promise.resolve();
      });
    },
  };
  return {
    source,
    publish: (channel: string | null) => listener?.('1', channel),
    reconnect: () => listener?.(null, null),
    pattern: () => pattern,
    released: () => released,
  };
}

describe('SP-180 receiveNotices', () => {
  it('announces the story named by a hint channel', async () => {
    const cache = fakeCache();
    const told: string[] = [];
    await receiveNotices(
      cache.source,
      (id) => told.push(id),
      () => undefined,
    );
    assert.equal(cache.pattern(), 'story:*:hint');
    cache.publish('story:abc:hint');
    cache.publish('story:other:thing');
    cache.publish(null);
    assert.deepEqual(told, ['abc']);
  });

  it('tells every subscription after a reconnect, since notices may be lost', async () => {
    const cache = fakeCache();
    let all = 0;
    await receiveNotices(
      cache.source,
      () => undefined,
      () => (all += 1),
    );
    cache.reconnect();
    assert.equal(all, 1);
  });

  it('returns the source release', async () => {
    const cache = fakeCache();
    const stop = await receiveNotices(
      cache.source,
      () => undefined,
      () => undefined,
    );
    await stop();
    assert.equal(cache.released(), true);
  });
});
