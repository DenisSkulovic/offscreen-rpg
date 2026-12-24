import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReadFailure } from './read-failure';

const title = 'Your stories could not be loaded.';

describe('ReadFailure', () => {
  it('DS-48 is an alert that says what could not be shown', () => {
    render(<ReadFailure title={title} description="This may be temporary." />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^Your stories could not be loaded\.This may be temporary\.$/,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('DS-48 calls onRetry without the press, and handles its rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const onRetry = vi.fn(() => Promise.reject(new Error('still down')));
    render(<ReadFailure title={title} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    // Node reports an unhandled rejection after the microtasks of this turn.
    await new Promise((resolve) => setImmediate(resolve));
    process.off('unhandledRejection', unhandled);
    expect(onRetry).toHaveBeenCalledExactlyOnceWith();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('DS-48 is pending while the read runs again', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    render(<ReadFailure title={title} onRetry={onRetry} retrying />);
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toHaveAttribute('disabled');
    await userEvent.click(button);
    expect(onRetry).not.toHaveBeenCalled();
  });
});
