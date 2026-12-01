import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearLaunchPointer,
  hashStoryLaunchRequest,
  loadLaunchPointer,
  parseLaunchPointer,
  readLaunchSlot,
  reserveLaunchPointer,
  saveLaunchPointer,
  type LaunchPointer,
} from './story-launch-intent-store';
import { makeBoundOwner } from '@/src/test/web-owner-fixture';
import {
  canonicalStoryLaunchRequestJson,
  type StoryLaunchRequest,
} from '@offscreen/story-interface/story-launch';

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

const slotKey = (id: string) => `offscreen:story-launch-pointer:v1:${id}`;
const rawSlot = () => sessionStorage.getItem(slotKey(viewerId));
const DAY_MS = 24 * 60 * 60 * 1000;

type FaultyStore = {
  data: Map<string, string>;
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
  removeItem: ReturnType<typeof vi.fn>;
};

/** Replaces sessionStorage with a Map-backed stub whose methods can be overridden. */
function stubStorage(
  overrides: Partial<
    Record<'getItem' | 'setItem' | 'removeItem', (...a: string[]) => unknown>
  > = {},
): FaultyStore {
  const data = new Map<string, string>();
  const store: FaultyStore = {
    data,
    getItem: vi.fn(overrides.getItem ?? ((k: string) => data.get(k) ?? null)),
    setItem: vi.fn(
      overrides.setItem ?? ((k: string, v: string) => void data.set(k, v)),
    ),
    removeItem: vi.fn(
      overrides.removeItem ?? ((k: string) => void data.delete(k)),
    ),
  };
  vi.stubGlobal('sessionStorage', store);
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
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
    sessionStorage.setItem(
      slotKey(viewerId),
      JSON.stringify(pointer({ createdAt: Date.now() - 25 * 60 * 60 * 1000 })),
    );
    expect(await loadLaunchPointer(capture, viewerId)).toBeNull();
    expect(rawSlot()).toBeNull();

    sessionStorage.setItem(
      slotKey(viewerId),
      JSON.stringify(pointer({ viewerId: otherViewer })),
    );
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

  it('a differing request digest retains the pointer (no hash-mismatch cleanup)', async () => {
    const request: StoryLaunchRequest = {
      operationId: '550e8400-e29b-41d4-a716-446655440000',
      source: { kind: 'prompt', prompt: 'BAH' },
    };
    const stored = pointer({
      operationId: request.operationId,
      requestHash: 'b'.repeat(64),
    });
    saveLaunchPointer(capture, stored);
    const digest = await hashStoryLaunchRequest(request);
    expect(digest).not.toBe(stored.requestHash);
    expect(await loadLaunchPointer(capture, viewerId, request)).toEqual(stored);
    expect(await loadLaunchPointer(capture, viewerId)).toEqual(stored);
    expect(rawSlot()).toBe(JSON.stringify(stored));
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

describe('launch slot read outcomes', () => {
  it('distinguishes absent, valid, expired, malformed, schema-invalid and viewer mismatch', () => {
    expect(readLaunchSlot(capture, viewerId)).toEqual({ kind: 'absent' });

    const valid = pointer();
    sessionStorage.setItem(slotKey(viewerId), JSON.stringify(valid));
    expect(readLaunchSlot(capture, viewerId)).toEqual({
      kind: 'present',
      pointer: valid,
    });

    const expiredRaw = JSON.stringify(
      pointer({ createdAt: Date.now() - DAY_MS - 1000 }),
    );
    sessionStorage.setItem(slotKey(viewerId), expiredRaw);
    expect(readLaunchSlot(capture, viewerId)).toEqual({
      kind: 'expired',
      raw: expiredRaw,
    });

    sessionStorage.setItem(slotKey(viewerId), '{not json');
    expect(readLaunchSlot(capture, viewerId)).toEqual({
      kind: 'invalid',
      raw: '{not json',
    });

    const badSchema = JSON.stringify({
      version: 1,
      viewerId,
      operationId: 'x',
    });
    sessionStorage.setItem(slotKey(viewerId), badSchema);
    expect(readLaunchSlot(capture, viewerId)).toEqual({
      kind: 'invalid',
      raw: badSchema,
    });

    const foreign = JSON.stringify(pointer({ viewerId: otherViewer }));
    sessionStorage.setItem(slotKey(viewerId), foreign);
    expect(readLaunchSlot(capture, viewerId)).toEqual({
      kind: 'invalid',
      raw: foreign,
    });
  });

  it('uses fake time for the exact TTL boundary', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const stored = pointer({ createdAt: Date.now() });
    sessionStorage.setItem(slotKey(viewerId), JSON.stringify(stored));
    vi.setSystemTime(Date.now() + DAY_MS);
    expect(readLaunchSlot(capture, viewerId).kind).toBe('present');
    vi.setSystemTime(Date.now() + 1);
    expect(readLaunchSlot(capture, viewerId).kind).toBe('expired');
  });

  it('reports unavailable when getItem throws or sessionStorage access throws', () => {
    stubStorage({
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(readLaunchSlot(capture, viewerId)).toEqual({ kind: 'unavailable' });
    vi.unstubAllGlobals();
    const original = Object.getOwnPropertyDescriptor(
      globalThis,
      'sessionStorage',
    );
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    try {
      expect(readLaunchSlot(capture, viewerId)).toEqual({
        kind: 'unavailable',
      });
    } finally {
      if (original) {
        Object.defineProperty(globalThis, 'sessionStorage', original);
      }
    }
  });

  it('never mutates storage on read and a stale capture cannot read', () => {
    const raw = '{bad';
    sessionStorage.setItem(slotKey(viewerId), raw);
    readLaunchSlot(capture, viewerId);
    expect(rawSlot()).toBe(raw);
    const second = makeBoundOwner();
    second.fence.retire();
    expect(() => readLaunchSlot(second.capture, viewerId)).toThrow();
  });
});

describe('reserveLaunchPointer', () => {
  it('reserves only an absent slot and stores exact bytes without a prompt', () => {
    const mine = pointer();
    expect(reserveLaunchPointer(capture, viewerId, mine)).toBe(true);
    expect(rawSlot()).toBe(JSON.stringify(mine));
    expect(rawSlot()).not.toMatch(/prompt|premise/i);
  });

  it('cannot replace an occupied valid slot even with a differing digest', () => {
    const first = pointer();
    expect(reserveLaunchPointer(capture, viewerId, first)).toBe(true);
    const rival = pointer({ requestHash: 'c'.repeat(64) });
    expect(reserveLaunchPointer(capture, viewerId, rival)).toBe(false);
    expect(rawSlot()).toBe(JSON.stringify(first));
    expect(() => saveLaunchPointer(capture, rival)).toThrow();
    expect(rawSlot()).toBe(JSON.stringify(first));
  });

  it('replaces expired and invalid entries only after compare-remove and absence reread', () => {
    sessionStorage.setItem(
      slotKey(viewerId),
      JSON.stringify(pointer({ createdAt: Date.now() - DAY_MS - 5 })),
    );
    const a = pointer();
    expect(reserveLaunchPointer(capture, viewerId, a)).toBe(true);
    expect(rawSlot()).toBe(JSON.stringify(a));
    sessionStorage.clear();
    sessionStorage.setItem(slotKey(viewerId), 'garbage');
    const b = pointer();
    expect(reserveLaunchPointer(capture, viewerId, b)).toBe(true);
    expect(rawSlot()).toBe(JSON.stringify(b));
  });

  it('refuses when an expired/invalid entry cannot be removed (reread not absent)', () => {
    const store = stubStorage({ removeItem: () => undefined });
    store.data.set(slotKey(viewerId), 'garbage');
    expect(reserveLaunchPointer(capture, viewerId, pointer())).toBe(false);
    expect(store.setItem).not.toHaveBeenCalled();
    expect(store.data.get(slotKey(viewerId))).toBe('garbage');
  });

  it('refuses when removeItem throws', () => {
    const store = stubStorage({
      removeItem: () => {
        throw new Error('denied');
      },
    });
    store.data.set(slotKey(viewerId), 'garbage');
    expect(reserveLaunchPointer(capture, viewerId, pointer())).toBe(false);
    expect(store.setItem).not.toHaveBeenCalled();
    expect(store.data.get(slotKey(viewerId))).toBe('garbage');
  });

  it('fails when setItem throws or readback differs, so no send is authorized', () => {
    const throwing = stubStorage({
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(reserveLaunchPointer(capture, viewerId, pointer())).toBe(false);
    expect(throwing.data.size).toBe(0);
    expect(() => saveLaunchPointer(capture, pointer())).toThrow();

    const dropping = stubStorage({ setItem: () => undefined });
    expect(reserveLaunchPointer(capture, viewerId, pointer())).toBe(false);
    expect(dropping.setItem).toHaveBeenCalledTimes(1);
  });

  it('fails when the slot is unavailable (getItem throws)', () => {
    const store = stubStorage({
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(reserveLaunchPointer(capture, viewerId, pointer())).toBe(false);
    expect(store.setItem).not.toHaveBeenCalled();
  });

  it('rejects wrong viewer, schema-invalid and expired candidate pointers', () => {
    expect(
      reserveLaunchPointer(
        capture,
        viewerId,
        pointer({ viewerId: otherViewer }),
      ),
    ).toBe(false);
    expect(
      reserveLaunchPointer(capture, viewerId, {
        ...pointer(),
        operationId: 'nope',
      }),
    ).toBe(false);
    expect(
      reserveLaunchPointer(
        capture,
        viewerId,
        pointer({ createdAt: Date.now() - DAY_MS - 5 }),
      ),
    ).toBe(false);
    expect(rawSlot()).toBeNull();
  });

  it('accepts hashless legacy pointers and stale capture cannot reserve', () => {
    const { requestHash: _omit, ...legacy } = pointer();
    expect(reserveLaunchPointer(capture, viewerId, legacy)).toBe(true);
    expect(readLaunchSlot(capture, viewerId)).toEqual({
      kind: 'present',
      pointer: legacy,
    });
    sessionStorage.clear();
    const second = makeBoundOwner();
    second.fence.retire();
    expect(() =>
      reserveLaunchPointer(second.capture, viewerId, pointer()),
    ).toThrow();
    expect(rawSlot()).toBeNull();
  });
});

describe('clearLaunchPointer outcomes', () => {
  it('clears only the exact pointer and preserves a replaced slot', () => {
    const mine = pointer();
    reserveLaunchPointer(capture, viewerId, mine);
    expect(clearLaunchPointer(capture, mine)).toBe(true);
    expect(rawSlot()).toBeNull();

    const replacement = pointer();
    reserveLaunchPointer(capture, viewerId, replacement);
    expect(clearLaunchPointer(capture, mine)).toBe(false);
    expect(rawSlot()).toBe(JSON.stringify(replacement));
  });

  it('same identity with a differing digest does not clear', () => {
    const stored = pointer();
    reserveLaunchPointer(capture, viewerId, stored);
    expect(
      clearLaunchPointer(capture, { ...stored, requestHash: 'd'.repeat(64) }),
    ).toBe(false);
    expect(rawSlot()).toBe(JSON.stringify(stored));
  });

  it('returns false on absent slot and when removal fails to take effect', () => {
    const mine = pointer();
    expect(clearLaunchPointer(capture, mine)).toBe(false);
    const store = stubStorage({ removeItem: () => undefined });
    reserveLaunchPointer(capture, viewerId, mine);
    expect(clearLaunchPointer(capture, mine)).toBe(false);
    expect(store.data.get(slotKey(viewerId))).toBe(JSON.stringify(mine));
  });

  it('returns false when read or remove throws', () => {
    const mine = pointer();
    const throwingRemove = stubStorage({
      removeItem: () => {
        throw new Error('denied');
      },
    });
    reserveLaunchPointer(capture, viewerId, mine);
    expect(clearLaunchPointer(capture, mine)).toBe(false);
    expect(throwingRemove.data.get(slotKey(viewerId))).toBe(
      JSON.stringify(mine),
    );

    stubStorage({
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(clearLaunchPointer(capture, mine)).toBe(false);
  });
});

describe('request digest', () => {
  it('keeps the canonical digest for a 24000-character prompt', async () => {
    const request: StoryLaunchRequest = {
      operationId: '550e8400-e29b-41d4-a716-446655440000',
      source: { kind: 'prompt', prompt: 'x'.repeat(24000) },
    };
    const expected = createHash('sha256')
      .update(canonicalStoryLaunchRequestJson(request))
      .digest('hex');
    expect(await hashStoryLaunchRequest(request)).toBe(expected);
  });
});
