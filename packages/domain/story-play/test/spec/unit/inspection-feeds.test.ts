// Specification: SP-140 (differences), SP-148 (change stream), SP-149 (preview batches).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createChangeHub } from '../../../src/inspection/change-hub.js';
import {
  publishPreviewsTo,
  receivePreviews,
} from '../../../src/inspection/preview-channel.js';
import { bestEffort } from '../../../src/inspection/sinks.js';
import { lineDiff } from '../../../src/inspection/diff.js';
import {
  createPreviewHub,
  PREVIEW_QUEUE_PIECES,
} from '../../../src/inspection/preview-hub.js';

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

  it('SP-148 a stream that waits is woken by the next change of its story', async () => {
    const hub = createChangeHub();
    const controller = new AbortController();
    const hints = iterate(hub.subscribe('s1', controller.signal));
    const next = hints.next();
    await Promise.resolve();
    hub.announce('s1');
    assert.equal((await next).done, false);
    controller.abort();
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
    hub.receive('a', { from: 1, to: 1, text: 'x' });
    hub.receive('a', { from: 2, to: 2, text: 'y' });
    const first = await batches.next();
    assert.deepEqual(first.value, { from: 1, to: 2, text: 'xy' });
    hub.receive('a', { from: 3, to: 3, text: 'z' });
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
      hub.receive('a', { from: i + 1, to: i + 1, text: 'p' });
    }
    const result = await batches.next();
    assert.ok(result.done !== true);
    const batch = result.value;
    assert.ok(batch.from > 1);
    assert.equal(batch.to, PREVIEW_QUEUE_PIECES + 4);
    controller.abort();
  });
});

describe('who a preview still reaches', () => {
  const allow = () => Promise.resolve(true);
  const piece = { from: 1, to: 1, text: 'x' };

  it('SP-141 a refused or failed read check before a batch withholds it and ends the stream', async () => {
    for (const permit of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('database gone')),
    ]) {
      const hub = createPreviewHub();
      const { signal } = new AbortController();
      const batches = iterate(hub.subscribe('a', signal, permit));
      hub.receive('a', piece);
      assert.deepEqual(await batches.next(), { done: true, value: undefined });
    }
  });

  it('SP-149 a waiting subscriber gets the next batch of its own attempt, and stops on abort', async () => {
    const hub = createPreviewHub();
    const first = new AbortController();
    const second = new AbortController();
    const leaving = iterate(hub.subscribe('a', first.signal, allow));
    const staying = iterate(hub.subscribe('a', second.signal, allow));
    const [left, next] = [leaving.next(), staying.next()];
    first.abort();
    assert.equal((await left).done, true);
    hub.receive('other', piece);
    hub.receive('a', piece);
    assert.deepEqual((await next).value, piece);
    second.abort();
    assert.equal((await staying.next()).done, true);
  });

  it('SP-148 a stream opened after its caller left ends at once', async () => {
    const signal = AbortSignal.abort();
    const hints = iterate(createChangeHub().subscribe('s1', signal));
    assert.equal((await hints.next()).done, true);
    const batches = iterate(createPreviewHub().subscribe('a', signal, allow));
    assert.equal((await batches.next()).done, true);
  });
});

describe('preview across processes', () => {
  /** A cache with pattern subscription, in memory. */
  function fakeCache() {
    const listeners: ((
      message: string | null,
      channel: string | null,
    ) => void)[] = [];
    return {
      async publish(channel: string, message: string) {
        await Promise.resolve();
        for (const listener of listeners) {
          listener(message, channel);
        }
      },
      subscribePattern(
        pattern: string,
        listener: (message: string | null, channel: string | null) => void,
      ) {
        assert.equal(pattern, 'preview:*');
        listeners.push(listener);
        return Promise.resolve(() => Promise.resolve());
      },
    };
  }

  it('SP-181 SP-149 a piece published by the Worker reaches the hub, numbered, for its attempt only', async () => {
    const cache = fakeCache();
    const hub = createPreviewHub();
    await receivePreviews(cache, hub.receive);
    const controller = new AbortController();
    const batches = iterate(
      hub.subscribe('a1', controller.signal, () => Promise.resolve(true)),
    );
    const publish = publishPreviewsTo(cache);
    await publish('other', 'x');
    await publish('a1', 'Hel');
    await publish('a1', 'lo');
    assert.deepEqual((await batches.next()).value, {
      from: 1,
      to: 2,
      text: 'Hello',
    });
    controller.abort();
  });

  it('SP-149 a piece lost between the Worker and the hub shows as a gap in the numbers', async () => {
    const cache = fakeCache();
    const hub = createPreviewHub();
    await receivePreviews(cache, hub.receive);
    const controller = new AbortController();
    const batches = iterate(
      hub.subscribe('a1', controller.signal, () => Promise.resolve(true)),
    );
    let sent = 0;
    const publish = publishPreviewsTo({
      publish: (channel, message) => {
        sent += 1;
        // The second message is lost on the way.
        return sent === 2 ? Promise.resolve() : cache.publish(channel, message);
      },
    });
    await publish('a1', 'one');
    await publish('a1', 'two');
    await publish('a1', 'three');
    assert.deepEqual((await batches.next()).value, {
      from: 1,
      to: 1,
      text: 'one',
    });
    assert.deepEqual((await batches.next()).value, {
      from: 3,
      to: 3,
      text: 'three',
    });
    controller.abort();
  });

  it('SP-149 the Worker numbers a bounded number of attempts, and forgets the one that sent longest ago', async () => {
    const bound = 1000;
    const sent: string[] = [];
    const publish = publishPreviewsTo({
      publish: (channel, message) => {
        sent.push(`${channel} ${message}`);
        return Promise.resolve();
      },
    });
    await publish('first', 'a');
    for (let n = 0; n < bound; n += 1) {
      await publish(`other-${String(n)}`, 'x');
    }
    await publish(`other-${String(bound - 1)}`, 'y');
    await publish('first', 'b');
    assert.match(sent.at(-2) ?? '', /"from":2/);
    assert.match(sent.at(-1) ?? '', /^preview:first .*"from":1/);
  });

  it('SP-181 a failing publisher and a reconnect change nothing for the attempt', async () => {
    const hub = createPreviewHub();
    let listen:
      ((message: string | null, channel: string | null) => void) | undefined;
    await receivePreviews(
      {
        subscribePattern: (_pattern, listener) => {
          listen = listener;
          return Promise.resolve(() => Promise.resolve());
        },
      },
      hub.receive,
    );
    listen?.(null, null);
    listen?.('x', 'not-a-preview-channel');
    listen?.('not json', 'preview:a1');
    const failing = publishPreviewsTo({
      publish: () => Promise.reject(new Error('down')),
    });
    await assert.rejects(async () => {
      await failing('a1', 'x');
    });
    await bestEffort(() => failing('a1', 'x'));
  });
});
