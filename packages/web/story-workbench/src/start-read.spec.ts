import { describe, expect, it, vi } from 'vitest';
import { startRead } from './start-read';

describe('startRead', () => {
  it('SWB-16 starts the read only when called, and leaves a failure to the query state', async () => {
    const read = vi.fn(() => Promise.reject(new Error('gone')));
    const callback = startRead(read);
    expect(read).not.toHaveBeenCalled();
    callback();
    expect(read).toHaveBeenCalledOnce();
    // An unhandled rejection would fail the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
