import { afterEach, describe, expect, it } from 'vitest';
import {
  clearResolutionEnvelope,
  loadResolutionEnvelope,
  saveResolutionEnvelope,
  type FrozenResolutionEnvelope,
} from './resolution-intent-store';
import { WebOwnerInactive } from './web-owner';
import { fixtureIds } from '@/src/test/story-fixtures';
import { makeBoundOwner, playerRef } from '@/src/test/web-owner-fixture';

const viewerId = 'viewer-test';
const key = `offscreen:resolution-intent:v1:${viewerId}:${fixtureIds.storyId}`;

function envelope(
  overrides: Partial<FrozenResolutionEnvelope> = {},
): FrozenResolutionEnvelope {
  return {
    version: 1,
    kind: 'resolution',
    viewerId,
    storyId: fixtureIds.storyId,
    operationId: fixtureIds.passageId,
    endpoint: `/api/stories/${fixtureIds.storyId}/resolutions/${fixtureIds.passageId}`,
    body: {
      expectedRevision: 1,
      submission: {
        interactionId: fixtureIds.interactionId,
        answer: { kind: 'choice.v1', optionId: 'walk' },
      },
    },
    requestDigest: 'b'.repeat(64),
    createdAt: Date.now(),
    ...overrides,
  };
}

afterEach(() => {
  sessionStorage.clear();
});

describe('resolution intent session store', () => {
  it('round-trips a frozen envelope for the same viewer/story', () => {
    const { capture } = makeBoundOwner(playerRef('a'));
    const saved = envelope();
    saveResolutionEnvelope(capture, saved);
    expect(loadResolutionEnvelope(capture, viewerId, fixtureIds.storyId)).toEqual(saved);
    clearResolutionEnvelope(capture, saved);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('rejects expired and cross-viewer envelopes (negative)', () => {
    const { capture } = makeBoundOwner(playerRef('a'));
    saveResolutionEnvelope(
      capture,
      envelope({ createdAt: Date.now() - 25 * 60 * 60 * 1000 }),
    );
    expect(loadResolutionEnvelope(capture, viewerId, fixtureIds.storyId)).toBeNull();

    saveResolutionEnvelope(capture, envelope({ viewerId: 'other-viewer' }));
    expect(loadResolutionEnvelope(capture, viewerId, fixtureIds.storyId)).toBeNull();
  });

  it('a stale capture neither saves, loads nor removes (negative)', () => {
    const { capture, fence } = makeBoundOwner(playerRef('a'));
    const saved = envelope();
    saveResolutionEnvelope(capture, saved);
    const raw = sessionStorage.getItem(key);
    fence.suspend();
    expect(() => saveResolutionEnvelope(capture, envelope({ operationId: fixtureIds.interactionId }))).toThrow(WebOwnerInactive);
    expect(() => loadResolutionEnvelope(capture, viewerId, fixtureIds.storyId)).toThrow(WebOwnerInactive);
    expect(() => clearResolutionEnvelope(capture, saved)).toThrow(WebOwnerInactive);
    expect(sessionStorage.getItem(key)).toBe(raw);
  });

  it('old owner callback cannot remove the new owner pointer; compare-remove keeps other operations', () => {
    const a = makeBoundOwner(playerRef('a'));
    const aEnvelope = envelope();
    saveResolutionEnvelope(a.capture, aEnvelope);
    a.fence.retire();
    const b = makeBoundOwner(playerRef('b'));
    const bEnvelope = envelope({ operationId: fixtureIds.interactionId, requestDigest: 'c'.repeat(64) });
    saveResolutionEnvelope(b.capture, bEnvelope);
    expect(() => clearResolutionEnvelope(a.capture, aEnvelope)).toThrow(WebOwnerInactive);
    expect(loadResolutionEnvelope(b.capture, viewerId, fixtureIds.storyId)).toEqual(bEnvelope);
    // Active owner but a different operation's expected identity: pointer stays.
    clearResolutionEnvelope(b.capture, aEnvelope);
    expect(loadResolutionEnvelope(b.capture, viewerId, fixtureIds.storyId)).toEqual(bEnvelope);
    clearResolutionEnvelope(b.capture, bEnvelope);
    expect(sessionStorage.getItem(key)).toBeNull();
  });
});
