import { ApiError } from '@offscreen/web-http';
import { describe, expect, it, vi } from 'vitest';
import { readHistory } from './story-refusal';

describe('readHistory', () => {
  it('SPW-24 passes on a failure that is no refusal', async () => {
    const onRefusal = vi.fn();
    const failure = new ApiError(503, 'unavailable');
    const read = () => Promise.reject(failure);
    await expect(
      readHistory(new AbortController().signal, read, onRefusal),
    ).rejects.toBe(failure);
    expect(onRefusal).not.toHaveBeenCalled();
  });
});
