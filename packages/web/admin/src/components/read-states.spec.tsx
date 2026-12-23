import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Loading, ReadFailure } from './read-states';

describe('read states', () => {
  it('ADW-9 ADW-27 announces what is loading', () => {
    render(<Loading what="usage" className="h-40" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading usage…');
  });

  it('ADW-9 ADW-27 alerts that a read failed and retries on request, joining a read in flight', async () => {
    const onRetry = vi.fn().mockResolvedValue(undefined);
    render(<ReadFailure what="Usage" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Usage could not be read right now.',
    );
    expect(onRetry).not.toHaveBeenCalled();
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith({ cancelRefetch: false });
  });
});
