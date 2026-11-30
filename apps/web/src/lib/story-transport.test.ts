import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  preferNewerSnapshot,
  readStorySnapshot,
  StorySnapshotReadError,
  submitStoryJson,
} from './story-transport';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import {
  deferred,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { WebOwnerInactive } from '@/src/shared/api/web-owner';
import {
  WebOwnerDenied,
  WebProtocolError,
} from '@/src/shared/api/web-transport';

afterEach(() => {
  vi.unstubAllGlobals();
});

function install(respond: Parameters<typeof makeFetchStub>[0]) {
  const f = makeFetchStub(respond);
  vi.stubGlobal('fetch', f.stub);
  return f;
}

describe('readStorySnapshot over the guarded transport', () => {
  it('GETs the v1 story path with the capture tag and parses a marked response', async () => {
    const owner = makeBoundOwner();
    const story = makeStorySnapshot({ viewVersion: 3, title: 'Guarded' });
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: story }));
    const result = await readStorySnapshot(owner.capture, fixtureIds.storyId);
    expect(result.current.content.title).toBe('Guarded');
    expect(f.calls).toEqual([
      {
        url: `/api/web/v1/stories/${fixtureIds.storyId}`,
        method: 'GET',
        ownerHeader: owner.capture.ref.tag,
      },
    ]);
  });

  it('surfaces a marked domain status as StorySnapshotReadError with that status', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { status: 500, body: { code: 'boom' } }));
    await expect(
      readStorySnapshot(owner.capture, fixtureIds.storyId),
    ).rejects.toMatchObject({ name: 'StorySnapshotReadError', status: 500 });
    expect(StorySnapshotReadError).toBeDefined();
  });

  it('refuses an unmarked response and a denied owner (negative)', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { body: makeStorySnapshot(), marked: false }));
    await expect(
      readStorySnapshot(owner.capture, fixtureIds.storyId),
    ).rejects.toBeInstanceOf(WebProtocolError);

    const denied = makeBoundOwner();
    install(() => markedResponse(denied.capture.ref.tag, { status: 401, body: {} }));
    await expect(
      readStorySnapshot(denied.capture, fixtureIds.storyId),
    ).rejects.toBeInstanceOf(WebOwnerDenied);
  });

  it('a suspended owner issues no follow-up GET (negative)', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: makeStorySnapshot() }));
    owner.fence.suspend();
    await expect(
      readStorySnapshot(owner.capture, fixtureIds.storyId),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls).toHaveLength(0);
  });

  it('does not accept an old result that completes after suspension (negative)', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    const f = install(() => gate.promise as unknown as Response);
    const pending = readStorySnapshot(owner.capture, fixtureIds.storyId);
    const outcome = expect(pending).rejects.toBeInstanceOf(WebOwnerInactive);
    await Promise.resolve();
    owner.fence.suspend();
    gate.resolve(markedResponse(owner.capture.ref.tag, { body: makeStorySnapshot({ title: 'Late' }) }));
    await outcome;
    expect(f.calls).toHaveLength(1);
  });

  it('same-tag stale activation is refused; the fresh activation reads (negative)', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: makeStorySnapshot() }));
    owner.fence.suspend();
    expect(owner.fence.resumeSame(owner.capture.ref.tag)).toBe(true);
    await expect(
      readStorySnapshot(owner.capture, fixtureIds.storyId),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls).toHaveLength(0);
    const fresh = owner.fence.capture();
    expect(fresh.activation).toBeGreaterThan(owner.capture.activation);
    await expect(readStorySnapshot(fresh, fixtureIds.storyId)).resolves.toMatchObject({
      id: fixtureIds.storyId,
    });
    expect(f.calls).toHaveLength(1);
  });
});

describe('submitStoryJson over the guarded transport', () => {
  it('PUTs JSON under the v1 prefix with the owner header and no suspended follow-up', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: {} }));
    const res = await submitStoryJson(owner.capture, {
      url: `/stories/${fixtureIds.storyId}/start`,
      body: { a: 1 },
    });
    expect(res.status).toBe(200);
    expect(f.calls).toEqual([
      {
        url: `/api/web/v1/stories/${fixtureIds.storyId}/start`,
        method: 'PUT',
        ownerHeader: owner.capture.ref.tag,
      },
    ]);
    owner.fence.suspend();
    await expect(
      submitStoryJson(owner.capture, { url: `/stories/${fixtureIds.storyId}/start`, body: {} }),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls).toHaveLength(1);
  });
});

describe('preferNewerSnapshot', () => {
  it('accepts a higher viewVersion for the same story payload shape', () => {
    const prior = makeStorySnapshot({ viewVersion: 4, title: 'Older scene' });
    const next = makeStorySnapshot({ viewVersion: 5, title: 'Newer scene' });
    expect(preferNewerSnapshot(prior, next).current.content.title).toBe(
      'Newer scene',
    );
  });

  it('rejects an older same-story snapshot (negative)', () => {
    const prior = makeStorySnapshot({
      viewVersion: 7,
      title: 'Authoritative scene',
    });
    const stale = makeStorySnapshot({
      viewVersion: 6,
      title: 'Stale late response',
    });
    expect(preferNewerSnapshot(prior, stale).current.content.title).toBe(
      'Authoritative scene',
    );
  });

  it('rejects a different story id even with a higher viewVersion (negative)', () => {
    const prior = makeStorySnapshot({
      viewVersion: 2,
      title: 'Story A',
    });
    const other = makeStorySnapshot({
      id: '99999999-9999-4999-8999-999999999999',
      viewVersion: 99,
      title: 'Story B',
    });
    expect(preferNewerSnapshot(prior, other).current.content.title).toBe(
      'Story A',
    );
  });

  it('keeps the prior when viewVersions match but next resolution is older', () => {
    const prior = makeStorySnapshot({
      viewVersion: 8,
      resolution: {
        state: 'pending',
        evidence: 'committed',
        version: 4,
      },
    });
    const next = makeStorySnapshot({
      viewVersion: 8,
      resolution: {
        state: 'running',
        evidence: 'committed',
        version: 2,
      },
    });
    expect(preferNewerSnapshot(prior, next).resolution?.version).toBe(4);
  });
});
