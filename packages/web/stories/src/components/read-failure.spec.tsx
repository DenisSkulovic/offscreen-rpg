import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReadFailure } from './read-failure';

const show = (retrying: boolean, onRetry = vi.fn()) =>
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
    const onRetry = vi.fn();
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
});
