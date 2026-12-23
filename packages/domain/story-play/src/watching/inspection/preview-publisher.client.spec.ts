// Specification: SP-140 (differences), SP-148 (change stream), SP-149 (preview batches).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PreviewPublisherClient } from './preview-publisher.client.js';
import { PREVIEW_PATTERN, readPreviewMessage } from './preview.rules.js';
import {
  inspectionOver,
  previewOf,
} from '../../../test/fixtures/inspection-over.js';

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
        assert.equal(pattern, PREVIEW_PATTERN);
        listeners.push(listener);
        return Promise.resolve(() => Promise.resolve());
      },
    };
  }

  it('SP-181 SP-149 a piece published by the Worker reaches the hub, numbered, for its attempt only', async () => {
    const cache = fakeCache();
    const { inspection } = inspectionOver();
    await inspection.receivePreviews(cache);
    const controller = new AbortController();
    const batches = await previewOf(inspection, 'a1', controller.signal);
    const publisher = new PreviewPublisherClient(cache);
    const publish = publisher.publish.bind(publisher);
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
    const { inspection } = inspectionOver();
    await inspection.receivePreviews(cache);
    const controller = new AbortController();
    const batches = await previewOf(inspection, 'a1', controller.signal);
    let sent = 0;
    const publisher = new PreviewPublisherClient({
      publish: (channel, message) => {
        sent += 1;
        // The second message is lost on the way.
        return sent === 2 ? Promise.resolve() : cache.publish(channel, message);
      },
    });
    const publish = publisher.publish.bind(publisher);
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
    const publisher = new PreviewPublisherClient({
      publish: (channel, message) => {
        sent.push(`${channel} ${message}`);
        return Promise.resolve();
      },
    });
    const publish = publisher.publish.bind(publisher);
    await publish('first', 'a');
    for (let n = 0; n < bound; n += 1) {
      await publish(`other-${String(n)}`, 'x');
    }
    await publish(`other-${String(bound - 1)}`, 'y');
    await publish('first', 'b');
    assert.match(sent.at(-2) ?? '', /"from":2/);
    assert.match(sent.at(-1) ?? '', /^preview:first .*"from":1/);
  });

  it('SP-181 a reconnect, another channel and an unreadable message carry nothing, and a failing publisher is its caller’s', async () => {
    for (const [message, channel] of [
      [null, null],
      ['x', 'not-a-preview-channel'],
      ['not json', 'preview:a1'],
      ['{"from":0,"to":1,"text":""}', 'preview:a1'],
    ] as const) {
      assert.equal(readPreviewMessage(message, channel), undefined);
    }
    const failing = new PreviewPublisherClient({
      publish: () => Promise.reject(new Error('down')),
    });
    await assert.rejects(failing.publish('a1', 'x'), /down/);
  });
});
