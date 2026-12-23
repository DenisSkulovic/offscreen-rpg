// Specification: SP-140 (differences), SP-148 (change stream), SP-149 (preview batches).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import { StoryAccessService } from '../../../src/story/story-access.service.js';
import { InspectionRepository } from '../../../src/watching/inspection/inspection.repository.js';
import { InspectionService } from '../../../src/watching/inspection/inspection.service.js';
import type {
  PublishedChanges,
  PreviewBatch,
} from '../../../src/watching/inspection/inspection.types.js';
import { lineDiff } from '../../../src/watching/inspection/line-diff.rules.js';
import { PreviewPublisherClient } from '../../../src/watching/inspection/preview-publisher.client.js';
import {
  PREVIEW_PATTERN,
  PREVIEW_QUEUE_PIECES,
  readPreviewMessage,
} from '../../../src/watching/inspection/preview.rules.js';
import { configOver, spendingOver } from './illustration-config.js';
import { STORY, USER, serverOf, storyUsage } from './illustration-fixtures.js';

const developer = { userId: USER };

interface Given {
  /** What the read check answers, one read at a time. */
  readonly mayRead?: () => Promise<boolean>;
  readonly allowlist?: readonly string[];
  readonly passage?: boolean;
  readonly libraryId?: string;
  readonly changes?: () => Promise<PublishedChanges | undefined>;
}

/** Inspection of a story that may be inspected, over stubbed records and Library. */
function inspectionOver(given: Given = {}) {
  const { db } = serverOf({});
  const { stories, members, captures, receipts } = createStoryServices();
  const access = Object.assign(
    new StoryAccessService(db, stories, members, captures, receipts),
    {
      mayRead: given.mayRead ?? (() => Promise.resolve(true)),
      readLibraryId: () => Promise.resolve(given.libraryId),
    },
  );
  const audited: string[] = [];
  const records = Object.assign(new InspectionRepository(db), {
    findInspectSetting: () => Promise.resolve(true),
    saveAudit: ({ subject }: { subject: string }) => {
      audited.push(subject);
      return Promise.resolve();
    },
    findAttemptStory: (attemptId: string) =>
      Promise.resolve(attemptId === 'gone' ? undefined : STORY),
    findPassageEdition: () =>
      Promise.resolve(given.passage ? { edition: 4 } : undefined),
  });
  const asked: unknown[] = [];
  const inspection = new InspectionService(
    access,
    records,
    createTextStore(),
    spendingOver({
      ...configOver(db).config,
      usage: storyUsage().services,
    }),
    {
      readChanges: (_tx, ref, cursor) => {
        asked.push([ref, cursor]);
        return given.changes?.() ?? Promise.resolve({ items: [] });
      },
    },
    given.allowlist ?? [USER],
  );
  return { inspection, audited, asked };
}

/** One attempt's preview stream, or the story's events once `ready` was read. */
async function previewOf(
  inspection: InspectionService,
  attemptId: string,
  signal: AbortSignal,
) {
  const opened = await inspection.preview(developer, attemptId, signal);
  assert.ok(!('refused' in opened));
  return iterate(opened);
}

async function eventsOf(inspection: InspectionService, signal: AbortSignal) {
  const opened = await inspection.events(developer, STORY, signal);
  assert.ok(!('refused' in opened));
  const events = iterate(opened);
  assert.deepEqual((await events.next()).value, {
    type: 'ready',
    storyId: STORY,
    developerId: USER,
  });
  return events;
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

/** The receiving side of a preview channel, subscribed; the result delivers one batch on it. */
async function channelInto(inspection: InspectionService) {
  let deliver: (message: string | null, channel: string | null) => void = () =>
    assert.fail('not subscribed');
  await inspection.receivePreviews({
    subscribePattern: (pattern, listener) => {
      assert.equal(pattern, PREVIEW_PATTERN);
      deliver = listener;
      return Promise.resolve(() => Promise.resolve());
    },
  });
  return (attemptId: string, batch: PreviewBatch): void => {
    deliver(JSON.stringify(batch), `preview:${attemptId}`);
  };
}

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
    const { inspection } = inspectionOver();
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    const first = events.next();
    await turn();
    inspection.announce('other');
    inspection.announce(STORY);
    inspection.announce(STORY);
    assert.deepEqual((await first).value, { type: 'changed' });
    const next = events.next();
    await turn();
    controller.abort();
    assert.equal((await next).done, true);
  });

  it('SP-148 a reconnect tells every open stream', async () => {
    const { inspection } = inspectionOver();
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    const next = events.next();
    await turn();
    inspection.announceAll();
    assert.equal((await next).done, false);
    controller.abort();
  });

  it('SP-148 SP-141 a change is permitted again, and a lost right ends the stream', async () => {
    let allowed = true;
    const { inspection, audited } = inspectionOver({
      mayRead: () => Promise.resolve(allowed),
    });
    const events = await eventsOf(inspection, new AbortController().signal);
    const next = events.next();
    await turn();
    allowed = false;
    inspection.announce(STORY);
    assert.equal((await next).done, true);
    assert.deepEqual(audited, ['events', 'events']);
  });
});

describe('preview batches', () => {
  it('SP-149 names the first and last piece of each batch', async () => {
    const { inspection: hub } = inspectionOver();
    const receive = await channelInto(hub);
    const controller = new AbortController();
    const batches = await previewOf(hub, 'a', controller.signal);
    await Promise.resolve();
    receive('a', { from: 1, to: 1, text: 'x' });
    receive('a', { from: 2, to: 2, text: 'y' });
    const first = await batches.next();
    assert.deepEqual(first.value, { from: 1, to: 2, text: 'xy' });
    receive('a', { from: 3, to: 3, text: 'z' });
    assert.deepEqual((await batches.next()).value, {
      from: 3,
      to: 3,
      text: 'z',
    });
    controller.abort();
  });

  it('SP-149 a subscriber that lost pieces sees the gap in the numbers', async () => {
    const { inspection: hub } = inspectionOver();
    const receive = await channelInto(hub);
    const controller = new AbortController();
    const batches = await previewOf(hub, 'a', controller.signal);
    for (let i = 0; i < PREVIEW_QUEUE_PIECES + 4; i += 1) {
      receive('a', { from: i + 1, to: i + 1, text: 'p' });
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
  const piece = { from: 1, to: 1, text: 'x' };

  it('SP-141 a refused or failed read check before a batch withholds it and ends the stream', async () => {
    for (const later of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('database gone')),
    ]) {
      let asked = 0;
      const { inspection: hub } = inspectionOver({
        mayRead: () => (asked++ === 0 ? Promise.resolve(true) : later()),
      });
      const receive = await channelInto(hub);
      const { signal } = new AbortController();
      const batches = await previewOf(hub, 'a', signal);
      receive('a', piece);
      assert.deepEqual(await batches.next(), { done: true, value: undefined });
    }
  });

  it('SP-149 a waiting subscriber gets the next batch of its own attempt, and stops on abort', async () => {
    const { inspection: hub } = inspectionOver();
    const receive = await channelInto(hub);
    const first = new AbortController();
    const second = new AbortController();
    const leaving = await previewOf(hub, 'a', first.signal);
    const staying = await previewOf(hub, 'a', second.signal);
    const [left, next] = [leaving.next(), staying.next()];
    first.abort();
    assert.equal((await left).done, true);
    receive('other', piece);
    receive('a', piece);
    assert.deepEqual((await next).value, piece);
    second.abort();
    assert.equal((await staying.next()).done, true);
  });

  it('SP-148 a stream opened after its caller left ends at once', async () => {
    const { inspection } = inspectionOver();
    const signal = AbortSignal.abort();
    const events = await eventsOf(inspection, signal);
    assert.equal((await events.next()).done, true);
    const batches = await previewOf(inspection, 'a', signal);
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

describe('published changes', () => {
  const at = { passage: true, libraryId: 'library' };

  it('SP-147 asks the Library for the passage’s edition of the story’s Library, audited', async () => {
    const { inspection, audited, asked } = inspectionOver(at);
    assert.deepEqual(await inspection.listChanges(developer, STORY, 2, 'doc'), {
      items: [],
    });
    assert.deepEqual(asked, [[{ collectionId: 'library', edition: 4 }, 'doc']]);
    assert.deepEqual(audited, ['changes:2']);
  });

  it('SP-141 SP-147 a missing passage or Library, a failed read and a developer not allowed are all not found', async () => {
    for (const given of [
      { libraryId: 'library' },
      { passage: true },
      { ...at, changes: () => Promise.resolve(undefined) },
      { ...at, changes: () => Promise.reject(new Error('gone')) },
      { ...at, allowlist: [] },
    ]) {
      const { inspection } = inspectionOver(given);
      assert.deepEqual(await inspection.listChanges(developer, STORY, 2), {
        refused: 'not_found',
      });
    }
  });

  it('SP-141 an attempt that is gone has no preview', async () => {
    const { inspection } = inspectionOver();
    const { signal } = new AbortController();
    assert.deepEqual(await inspection.preview(developer, 'gone', signal), {
      refused: 'not_found',
    });
  });
});
