import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { InspectionFrame } from '@offscreen/story-play/schemas';
import { DevFrames } from './dev-frames.state.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));

async function all(source: AsyncIterable<InspectionFrame>) {
  const frames: InspectionFrame[] = [];
  for await (const frame of source) {
    frames.push(frame);
  }
  return frames;
}

const frames = () => new DevFrames('owner-1', new AbortController());

test('SP-148 SP-149 API-40 a developer stream names its owner and interleaves its sources', async () => {
  const stream = frames();
  async function* events() {
    await Promise.resolve();
    yield { type: 'ready', storyId: 's', developerId: 'user-1' } as const;
    yield { type: 'changed' } as const;
    return 'left' as const;
  }
  const got = await all(
    stream.interleave(stream.changes(events()), [stream.previewUnavailable()]),
  );
  assert.deepEqual(got[0], { type: 'ready', owner: 'owner-1', storyId: 's' });
  assert.deepEqual(
    got
      .slice(1)
      .map((frame) => frame.type)
      .sort(),
    ['changed', 'preview-unavailable'],
  );
});

test('API-40 ready is the first frame, however long it takes and whatever else is there before it', async () => {
  const stream = frames();
  async function* late() {
    await turn();
    await turn();
    yield { type: 'ready', storyId: 's', developerId: 'user-1' } as const;
    return 'left' as const;
  }
  const got = await all(
    stream.interleave(stream.changes(late()), [stream.previewUnavailable()]),
  );
  assert.deepEqual(
    got.map((frame) => frame.type),
    ['ready', 'preview-unavailable'],
  );
});

test('SP-149 each preview batch names its attempt', async () => {
  async function* batches() {
    await Promise.resolve();
    yield { step: 1, from: 1, to: 2, text: 'ab' };
    yield { step: 2, from: 1, to: 1, text: 'c' };
  }
  assert.deepEqual(await all(frames().previews(batches(), 'attempt-1')), [
    {
      type: 'preview',
      attemptId: 'attempt-1',
      step: 1,
      from: 1,
      to: 2,
      text: 'ab',
    },
    {
      type: 'preview',
      attemptId: 'attempt-1',
      step: 2,
      from: 1,
      to: 1,
      text: 'c',
    },
  ]);
});

/** A change stream that says `ready` and a quiet tick, and then why it ends. */
async function* refused() {
  await Promise.resolve();
  yield { type: 'ready', storyId: 's', developerId: 'user-1' } as const;
  yield { type: 'quiet' } as const;
  return 'refused' as const;
}

test('API-103 API-139 a quiet event is a heartbeat, and the end of the changes closes the other sources', async () => {
  const abort = new AbortController();
  const stream = new DevFrames('owner-1', abort);

  const got = await all(stream.changes(refused()));

  assert.deepEqual(got.at(-1), { type: 'heartbeat' });
  assert.equal(abort.signal.aborted, true);
});

test('API-139 API-142 no frame follows the end of the change stream, and its reason is the answer', async () => {
  const stream = frames();
  await all(stream.changes(refused()));
  async function* late() {
    await Promise.resolve();
    yield { type: 'preview-unavailable' } as const;
  }

  const admitted = stream.admitted(late(), () => Promise.resolve(true));

  assert.deepEqual(await admitted.next(), { done: true, value: 'refused' });
});

test.each([
  { look: 'says no', stands: () => Promise.resolve(false), why: 'refused' },
  {
    look: 'has no answer',
    stands: () => Promise.reject(new Error('unreadable')),
    why: 'unanswered',
  },
])(
  'API-142 a frame is not given when the look at the session $look',
  async ({ stands, why }) => {
    const abort = new AbortController();
    const stream = new DevFrames('owner-1', abort);

    const admitted = stream.admitted(stream.previewUnavailable(), stands);

    assert.deepEqual(await admitted.next(), { done: true, value: why });
    assert.equal(abort.signal.aborted, true);
  },
);

test('API-40 frames arrive in the order their sources give them, and closing closes every source', async () => {
  const closed: string[] = [];
  const gates: Record<string, () => void> = {};
  async function* gated(
    name: 'changed' | 'heartbeat',
  ): AsyncGenerator<InspectionFrame> {
    try {
      for (;;) {
        await new Promise<void>((resolve) => (gates[name] = resolve));
        yield { type: name };
      }
    } finally {
      closed.push(name);
    }
  }
  const merged = frames().interleave(gated('changed'), [gated('heartbeat')]);
  const first = merged.next();
  await turn();
  gates.changed?.();
  assert.deepEqual((await first).value, { type: 'changed' });
  const second = merged.next();
  await turn();
  gates.heartbeat?.();
  assert.deepEqual((await second).value, { type: 'heartbeat' });
  const third = merged.next();
  gates.changed?.();
  assert.deepEqual((await third).value, { type: 'changed' });
  const closing = merged.return(undefined);
  // A source waiting for its next frame closes once that wait ends.
  await turn();
  gates.changed?.();
  gates.heartbeat?.();
  await closing;
  assert.deepEqual(closed.sort(), ['changed', 'heartbeat']);
});
