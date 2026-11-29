import { describe, expect, it, vi } from 'vitest';
import {
  WebOwnerInactive,
  assertClientCapture,
  associateClientFence,
  createOwnerFence,
  fenceForClient,
  releaseClientFence,
} from './web-owner';
import { createBrowserQueryClient } from './query-client';
import { makeBoundOwner, playerRef, playerTag } from '@/src/test/web-owner-fixture';

describe('OwnerFence capture / suspend / resumeSame / retire', () => {
  it('captures the exact activation and invalidates it on suspend', () => {
    const { fence, capture } = makeBoundOwner();
    expect(fence.isCurrent(capture)).toBe(true);
    fence.suspend();
    expect(fence.isCurrent(capture)).toBe(false);
    expect(() => fence.capture()).toThrow(WebOwnerInactive);
    expect(() => fence.assertCurrent(capture)).toThrow(WebOwnerInactive);
  });

  it('resumeSame needs the same tag and gives a NEW activation (stale same-tag capture stays dead)', () => {
    const { fence, capture: old } = makeBoundOwner();
    fence.suspend();
    expect(fence.resumeSame(playerTag('c'))).toBe(false); // foreign tag
    expect(fence.getState()).toBe('suspended');
    expect(fence.resumeSame(playerTag('a'))).toBe(true);
    expect(fence.resumeSame(playerTag('a'))).toBe(false); // not suspended any more
    expect(fence.isCurrent(old)).toBe(false);
    const fresh = fence.capture();
    expect(fresh.activation).toBeGreaterThan(old.activation);
    expect(fence.isCurrent(fresh)).toBe(true);
  });

  it('retire is terminal, idempotent, runs cleanup once and cannot resume', () => {
    const { fence, capture } = makeBoundOwner();
    const cleanup = vi.fn();
    const suspendHook = vi.fn();
    fence.onRetire(cleanup);
    fence.onSuspend(suspendHook);
    fence.retire();
    fence.retire();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(suspendHook).toHaveBeenCalledTimes(1);
    expect(fence.resumeSame(playerTag('a'))).toBe(false);
    expect(fence.isCurrent(capture)).toBe(false);
    const late = vi.fn();
    fence.onRetire(late); // runs immediately when already retired
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('suspend runs hooks once and a throwing hook does not stop others', () => {
    const { fence } = makeBoundOwner();
    const second = vi.fn();
    fence.onSuspend(() => {
      throw new Error('boom');
    });
    fence.onSuspend(second);
    fence.suspend();
    fence.suspend();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('publishes a stable snapshot that changes only on transition', () => {
    const { fence } = makeBoundOwner();
    const first = fence.getSnapshot();
    expect(fence.getSnapshot()).toBe(first);
    const listener = vi.fn();
    fence.subscribe(listener);
    fence.suspend();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(fence.getSnapshot()).not.toBe(first);
    expect(fence.getSnapshot().state).toBe('suspended');
  });
});

describe('same viewer, different owner', () => {
  it('a capture from owner A is not accepted for owner B or its client', () => {
    const a = makeBoundOwner(playerRef('a'));
    const b = makeBoundOwner(playerRef('b'));
    expect(() => b.fence.assertCurrent(a.capture)).toThrow(WebOwnerInactive);
    expect(() => assertClientCapture(b.queryClient, a.capture)).toThrow(WebOwnerInactive);
    expect(() => assertClientCapture(a.queryClient, b.capture)).toThrow(WebOwnerInactive);
    expect(() => assertClientCapture(a.queryClient, a.capture)).not.toThrow();
  });
});

describe('client <-> fence association', () => {
  it('is explicit, one fence per client, and releasable; unassociated client rejects every capture', () => {
    const client = createBrowserQueryClient();
    const fence = createOwnerFence(playerRef());
    expect(fenceForClient(client)).toBeUndefined();
    expect(() => assertClientCapture(client, fence.capture())).toThrow(WebOwnerInactive);
    associateClientFence(client, fence);
    associateClientFence(client, fence); // idempotent for the same fence
    expect(() => associateClientFence(client, createOwnerFence(playerRef('c')))).toThrow();
    releaseClientFence(client);
    expect(fenceForClient(client)).toBeUndefined();
  });

  it('the fence ref is immutable and detached from the caller object', () => {
    const ref = { purpose: 'player' as const, tag: playerTag('a') };
    const fence = createOwnerFence(ref);
    expect(Object.isFrozen(fence.ref)).toBe(true);
    expect(fence.ref).not.toBe(ref);
  });
});
