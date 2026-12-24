import { describe, expect, it } from 'vitest';
import { readAbortSignal } from './abort-signal';

describe('readAbortSignal', () => {
  it('SPW-8 reads the session scope a mutation carries, and nothing else as one', () => {
    const { signal } = new AbortController();
    expect(readAbortSignal(signal)).toBe(signal);
    expect(readAbortSignal({ aborted: true })).toBeUndefined();
    expect(readAbortSignal(undefined)).toBeUndefined();
  });
});
