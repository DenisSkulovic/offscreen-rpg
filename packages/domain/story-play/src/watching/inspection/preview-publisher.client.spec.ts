// Specification: SP-140 (differences), SP-148 (change stream), SP-149, SP-251, SP-252 (preview
// batches).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { PreviewPublisherClient } from './preview-publisher.client.js';
import { PREVIEW_PATTERN } from './preview.rules.js';
import {
  inspectionOver,
  previewOf,
} from '../../../test/fixtures/inspection-over.js';
import type { PreviewSteps } from '../../../test/fixtures/target.js';

describe('preview across processes', () => {
  /** A cache with pattern subscription, in memory. */
  function fakeCache() {
    const listeners: ((
      message: string | undefined,
      channel: string | undefined,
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
        listener: (
          message: string | undefined,
          channel: string | undefined,
        ) => void,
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
    const publisher: PreviewSteps = new PreviewPublisherClient(cache);
    await publisher.openStep('other', 1)('x');
    const write = publisher.openStep('a1', 1);
    await write('Hel');
    await write('lo');
    assert.deepEqual((await batches.next()).value, {
      step: 1,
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
    const publisher: PreviewSteps = new PreviewPublisherClient({
      publish: (channel, message) => {
        sent += 1;
        // The second message is lost on the way.
        return sent === 2 ? Promise.resolve() : cache.publish(channel, message);
      },
    });
    const write = publisher.openStep('a1', 1);
    await write('one');
    await write('two');
    await write('three');
    assert.deepEqual((await batches.next()).value, {
      step: 1,
      from: 1,
      to: 1,
      text: 'one',
    });
    assert.deepEqual((await batches.next()).value, {
      step: 1,
      from: 3,
      to: 3,
      text: 'three',
    });
    controller.abort();
  });

  /** What the hub hands a developer after the steps were written. */
  async function batchesAfter(
    writes: (publisher: PreviewSteps) => Promise<void>,
    count: number,
  ) {
    const cache = fakeCache();
    const { inspection } = inspectionOver();
    await inspection.receivePreviews(cache);
    const controller = new AbortController();
    const batches = await previewOf(inspection, 'a1', controller.signal);
    await writes(new PreviewPublisherClient(cache));
    const read: unknown[] = [];
    for (let n = 0; n < count; n += 1) {
      read.push((await batches.next()).value);
    }
    controller.abort();
    return read;
  }

  it('SP-251 the pieces of a preview are numbered within their model step, which each batch names', async () => {
    const read = await batchesAfter(async (publisher) => {
      const first = publisher.openStep('a1', 1);
      await first('a');
      await first('b');
      await publisher.openStep('a1', 2)('c');
    }, 2);
    assert.deepEqual(read, [
      { step: 1, from: 1, to: 2, text: 'ab' },
      { step: 2, from: 1, to: 1, text: 'c' },
    ]);
  });

  it('SP-252 a new try of a model step is numbered from 1 and begins a new batch', async () => {
    const read = await batchesAfter(async (publisher) => {
      await publisher.openStep('a1', 1)('lost');
      const again = publisher.openStep('a1', 1);
      await again('a');
      await again('b');
    }, 2);
    assert.deepEqual(read, [
      { step: 1, from: 1, to: 1, text: 'lost' },
      { step: 1, from: 1, to: 2, text: 'ab' },
    ]);
  });

  it('SP-181 a failing publisher is its caller’s', async () => {
    const failing: PreviewSteps = new PreviewPublisherClient({
      publish: () => Promise.reject(new Error('down')),
    });
    await assert.rejects(failing.openStep('a1', 1)('x'), /down/);
  });
});
