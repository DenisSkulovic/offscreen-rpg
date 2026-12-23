import { describe, expect, it } from 'vitest';
import { abortSignalOf } from './abort-signal-of';

describe('abortSignalOf', () => {
  it('SPW-8 reads the session scope a mutation carries, and nothing else as one', () => {
    const { signal } = new AbortController();
    expect(abortSignalOf(signal)).toBe(signal);
    expect(abortSignalOf({ aborted: true })).toBeUndefined();
    expect(abortSignalOf(undefined)).toBeUndefined();
  });
});
