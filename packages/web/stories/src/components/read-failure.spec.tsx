import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReadFailure } from './read-failure';

const show = (retrying: boolean, onRetry = vi.fn(() => Promise.resolve())) =>
  render(
    <ReadFailure
      title="Your stories are unavailable"
      description="This page may be out of date."
      onRetry={onRetry}
      retrying={retrying}
    />,
  );
const retry = () =>
  within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' });

describe('ReadFailure', () => {
  it('STW-5 STW-30 alerts with what failed and retries from the keyboard', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();
    show(false, onRetry);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your stories are unavailable',
    );
    await user.tab();
    expect(retry()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('STW-7 offers no second retry while one is reading', () => {
    show(true);
    expect(retry()).toBeDisabled();
  });

  it('STW-5 STW-7 a retry that fails again leaves the failure to the read', async () => {
    let reads = 0;
    // Not a vi.fn: it would handle the rejection itself.
    const lost = () => {
      reads += 1;
      return Promise.reject(new Error('lost'));
    };
    render(
      <ReadFailure
        title="Unavailable"
        description="Later."
        onRetry={lost}
        retrying={false}
      />,
    );
    expect(reads).toBe(0);
    await userEvent.click(retry());
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
