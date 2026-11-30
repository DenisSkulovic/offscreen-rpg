import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLaunchPointer,
  hashStoryLaunchRequest,
  loadLaunchPointer,
  parseLaunchPointer,
  saveLaunchPointer,
  type LaunchPointer,
} from './story-launch-intent-store';
import { makeBoundOwner } from '@/src/test/web-owner-fixture';
import type { StoryLaunchRequest } from '@offscreen/story-interface/story-launch';

const viewerId = 'viewer-launch';
const otherViewer = 'viewer-other';

function pointer(overrides: Partial<LaunchPointer> = {}): LaunchPointer {
  return {
    version: 1,
    viewerId,
    operationId: crypto.randomUUID(),
    requestHash: 'a'.repeat(64),
    createdAt: Date.now(),
    ...overrides,
  };
}

const { capture } = makeBoundOwner();

afterEach(() => {
  sessionStorage.clear();
});

describe('story launch pointer session store', () => {
  it('round-trips a launch pointer without storing a prompt', async () => {
    const saved = pointer();
    saveLaunchPointer(capture, saved);
    const loaded = await loadLaunchPointer(capture, viewerId);
    expect(loaded).toEqual(saved);
    expect(loaded).not.toHaveProperty('prompt');
    expect(JSON.stringify(loaded)).not.toMatch(/premise|prompt/i);
  });

  it('rejects expired, cross-viewer and corrupt pointers', async () => {
    saveLaunchPointer(capture, pointer({ createdAt: Date.now() - 25 * 60 * 60 * 1000 }));
    expect(await loadLaunchPointer(capture, viewerId)).toBeNull();

    saveLaunchPointer(capture, pointer({ viewerId: otherViewer }));
    expect(await loadLaunchPointer(capture, viewerId)).toBeNull();

    expect(
      parseLaunchPointer({
        version: 1,
        viewerId,
        operationId: 'not-a-uuid',
      }),
    ).toBeNull();
  });

  it('hashStoryLaunchRequest is stable 64 hex', async () => {
    const request: StoryLaunchRequest = {
      operationId: '550e8400-e29b-41d4-a716-446655440000',
      source: { kind: 'prompt', prompt: 'A lone outlander in Balmora.' },
    };
    const hash = await hashStoryLaunchRequest(request);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashStoryLaunchRequest(request)).toBe(hash);
  });

  it('rejects a pointer when requestHash does not match the request', async () => {
    const request: StoryLaunchRequest = {
      operationId: '550e8400-e29b-41d4-a716-446655440000',
      source: { kind: 'prompt', prompt: 'BAH' },
    };
    saveLaunchPointer(capture,
      pointer({
        operationId: request.operationId,
        requestHash: 'b'.repeat(64),
      }),
    );
    expect(await loadLaunchPointer(capture, viewerId, request)).toBeNull();
    expect(await loadLaunchPointer(capture, viewerId)).toBeNull();
  });

  it('exact compare-remove leaves a replacement pointer and removes the identical one', async () => {
    const replacement = pointer({ operationId: crypto.randomUUID() });
    const old = pointer({ operationId: crypto.randomUUID() });
    saveLaunchPointer(capture, replacement);
    expect(clearLaunchPointer(capture, old)).toBe(false);
    expect(await loadLaunchPointer(capture, viewerId)).toEqual(replacement);
    expect(clearLaunchPointer(capture, { ...replacement })).toBe(true);
    expect(await loadLaunchPointer(capture, viewerId)).toBeNull();
  });

  it('stores no owner tag and a stale capture cannot save, load or clear (negative)', async () => {
    const saved = pointer();
    saveLaunchPointer(capture, saved);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toMatch(/v1\.player|v1\.staff/);
    const second = makeBoundOwner();
    second.fence.retire();
    const ended = second.capture;
    expect(() => saveLaunchPointer(ended, pointer())).toThrow();
    await expect(loadLaunchPointer(ended, viewerId)).rejects.toThrow();
    expect(() => clearLaunchPointer(ended, saved)).toThrow();
    expect(await loadLaunchPointer(capture, viewerId)).toEqual(saved);
  });
});
