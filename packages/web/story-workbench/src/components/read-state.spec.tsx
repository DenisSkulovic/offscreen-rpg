import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { click } from '../../test/fixtures/render';
import { ReadFailed } from './read-state';

describe('ReadFailed', () => {
  it('SWB-16 is an alert that says what failed and offers a retry', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    render(<ReadFailed onRetry={onRetry}>Steps could not be read.</ReadFailed>);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Steps could not be read.',
    );
    await click('Try again');
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('SWB-16 a retry that fails again leaves the failure to the read', async () => {
    let reads = 0;
    // Not a vi.fn: it would handle the rejection itself.
    const lost = () => {
      reads += 1;
      return Promise.reject(new Error('lost'));
    };
    render(<ReadFailed onRetry={lost}>Steps could not be read.</ReadFailed>);
    expect(reads).toBe(0);
    await click('Try again');
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
