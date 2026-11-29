import { afterEach, describe, expect, it } from 'vitest';
import {
  clearStartEnvelope,
  loadStartEnvelope,
  parseStartEnvelope,
  saveStartEnvelope,
  type FrozenStartEnvelope,
} from './start-intent-store';
import { makeBoundOwner } from '@/src/test/web-owner-fixture';
import { fixtureDraftId } from '@/src/test/draft-fixtures';
import {
  fixtureCandidateId,
  fixtureStartStoryId,
} from '@/src/test/opening-fixtures';

const viewerId = 'viewer-start';

function envelope(
  overrides: Partial<FrozenStartEnvelope> = {},
): FrozenStartEnvelope {
  return {
    version: 1,
    kind: 'start',
    viewerId,
    draftId: fixtureDraftId,
    storyId: fixtureStartStoryId,
    candidateId: fixtureCandidateId,
    expectedDraftRevision: 1,
    campaign: {
      mechanics: false,
      locked: true,
      pace: { kind: 'rate', fictionalSeconds: 1, realSeconds: 1 },
    },
    createdAt: Date.now(),
    ...overrides,
  };
}

const { capture, fence } = makeBoundOwner();

afterEach(() => {
  sessionStorage.clear();
});

describe('start intent session store', () => {
  it('round-trips a frozen Start envelope for the same viewer/story', () => {
    const saved = envelope();
    saveStartEnvelope(capture, saved);
    expect(loadStartEnvelope(capture, viewerId, fixtureStartStoryId)).toEqual(saved);
  });

  it('rejects expired, cross-viewer and corrupt captures (negative)', () => {
    saveStartEnvelope(
      capture,
      envelope({ createdAt: Date.now() - 25 * 60 * 60 * 1000 }),
    );
    expect(loadStartEnvelope(capture, viewerId, fixtureStartStoryId)).toBeNull();

    saveStartEnvelope(capture, envelope({ viewerId: 'other-viewer' }));
    expect(loadStartEnvelope(capture, viewerId, fixtureStartStoryId)).toBeNull();

    expect(
      parseStartEnvelope({
        version: 1,
        kind: 'start',
        viewerId,
        // missing required fields
      }),
    ).toBeNull();
  });

  it('exact compare-remove leaves a mismatched entry and removes an identical one', () => {
    const stored = envelope({ expectedDraftRevision: 2 });
    saveStartEnvelope(capture, stored);
    const stale = envelope({ expectedDraftRevision: 1, createdAt: stored.createdAt });
    expect(clearStartEnvelope(capture, stale)).toBe(false);
    expect(loadStartEnvelope(capture, viewerId, fixtureStartStoryId)).toEqual(stored);
    expect(clearStartEnvelope(capture, { ...stored })).toBe(true);
    expect(loadStartEnvelope(capture, viewerId, fixtureStartStoryId)).toBeNull();
  });

  it('stored envelope carries no owner tag and a stale capture cannot touch storage (negative)', () => {
    saveStartEnvelope(capture, envelope());
    const raw = JSON.stringify(Object.entries(sessionStorage));
    expect(raw).not.toMatch(/v1\.player|v1\.staff/);
    const second = makeBoundOwner();
    second.fence.retire();
    const ended = second.capture;
    expect(() => saveStartEnvelope(ended, envelope({ expectedDraftRevision: 9 }))).toThrow();
    expect(() => loadStartEnvelope(ended, viewerId, fixtureStartStoryId)).toThrow();
    expect(() => clearStartEnvelope(ended, envelope())).toThrow();
    expect(loadStartEnvelope(capture, viewerId, fixtureStartStoryId)).toEqual(
      expect.objectContaining({ expectedDraftRevision: 1 }),
    );
    void fence;
  });
});
