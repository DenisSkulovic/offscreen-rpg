import { describe, expect, it, vi } from 'vitest';
import { readAgain } from './read-again';

describe('reading again on a click', () => {
  it('STW-5 STW-7 reads once for each click and leaves a failure to the query', async () => {
    let reads = 0;
    // Not `vi.fn`: it would itself handle the rejection.
    const read = () => {
      reads += 1;
      return Promise.reject(new Error('still down'));
    };
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const click = readAgain(read);
    expect(reads).toBe(0);
    click();
    click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);
    expect(reads).toBe(2);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
