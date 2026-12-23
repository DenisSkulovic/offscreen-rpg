import { describe, expect, it } from 'vitest';
import { readOnClick } from './read-on-click';

describe('a read started by a click', () => {
  it('LW-12 starts the read only when clicked, and a failure does not escape', async () => {
    let reads = 0;
    // Not a vi.fn: it would handle the rejection itself.
    const onClick = readOnClick(() => {
      reads += 1;
      return Promise.reject(new Error('lost'));
    });
    expect(reads).toBe(0);
    onClick();
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
