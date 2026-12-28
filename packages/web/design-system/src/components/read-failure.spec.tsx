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
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('DS-70 announces "Loading…" while the read that a press started runs', async () => {
    const onRetry = () => Promise.resolve();
    const { rerender } = render(
      <ReadFailure title={title} onRetry={onRetry} />,
    );
    // The region is there before it has anything to say, or nobody hears it.
    const region = document.querySelector('[aria-live="polite"]');
    expect(region).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    rerender(<ReadFailure title={title} onRetry={onRetry} retrying />);
    expect(region).toHaveTextContent('Loading…');

    rerender(<ReadFailure title={title} onRetry={onRetry} />);
    expect(region).toBeEmptyDOMElement();
  });

  it('DS-71 announces its alert again when the read fails again', async () => {
    const onRetry = () => Promise.resolve();
    const { rerender } = render(
      <ReadFailure title={title} onRetry={onRetry} />,
    );
    const before = screen.getByText(title);

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    rerender(<ReadFailure title={title} onRetry={onRetry} retrying />);
    expect(screen.getByText(title)).toBe(before);
    rerender(<ReadFailure title={title} onRetry={onRetry} />);

    // A live region announces what is put into it: the same words, as a new node.
    expect(screen.getByRole('alert')).toContainElement(screen.getByText(title));
    expect(screen.getByText(title)).not.toBe(before);
  });

  it('DS-70 DS-71 says nothing of a read that nobody asked for', () => {
    const onRetry = () => Promise.resolve();
    const { rerender } = render(
      <ReadFailure title={title} onRetry={onRetry} />,
    );
    const before = screen.getByText(title);
    rerender(<ReadFailure title={title} onRetry={onRetry} retrying />);
    expect(
      document.querySelector('[aria-live="polite"]'),
    ).toBeEmptyDOMElement();
    rerender(<ReadFailure title={title} onRetry={onRetry} />);
    expect(screen.getByText(title)).toBe(before);
  });
});
