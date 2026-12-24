import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { queryRetryButton, retryButton } from '../../test/fixtures/actions';
import type { ChangeState } from '../hooks/use-change-save';
import { ChangeOutcome } from './change-outcome';

const command = 'command-1';
const saved = (status: 'applied' | 'sameCommand'): ChangeState<string> => ({
  status: 'saved',
  command,
  receipt: { status, version: '9' },
});
const refused: ChangeState<string> = {
  status: 'refused',
  command,
  why: 'the limit changed.',
};
const unconfirmed: ChangeState<string> = {
  status: 'unconfirmed',
  command,
  isRetrying: false,
};

/** Shows a change that is sent, and then what became of it. */
function show(change: ChangeState<string>) {
  const onRetry = vi.fn<(sent: string) => void>();
  const outcome = (state: ChangeState<string>) => (
    <ChangeOutcome
      change={state}
      target={(sent) => `the target of ${sent}`}
      onRetry={onRetry}
    />
  );
  const { rerender } = render(outcome({ status: 'sending' }));
  const regions = {
    status: screen.getByRole('status'),
    alert: screen.getByRole('alert'),
  };
  rerender(outcome(change));
  return {
    onRetry,
    regions,
    user: userEvent.setup(),
    become: (state: ChangeState<string>) => {
      rerender(outcome(state));
    },
  };
}

describe('ChangeOutcome', () => {
  it('ADW-24 ADW-27 says politely that a change is being sent', () => {
    show({ status: 'sending' });
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
  });

  it.each([
    ['saved', saved('applied'), 'status', /^Saved to the target of command-1/],
    ['refused', refused, 'alert', /^Not saved to the target/],
    ['unknown', unconfirmed, 'alert', /may or may not have been saved/],
  ] as const)(
    'ADW-24 ADW-27 moves focus to a %s outcome when it arrives, in a region that was there before',
    (name, change, role, text) => {
      const { regions } = show(change);
      const outcome = within(regions[role]).getByText(text);
      expect(outcome.closest('[tabindex="-1"]')).toHaveFocus();
    },
  );

  it('ADW-19 shows a sameCommand receipt as already saved', () => {
    show(saved('sameCommand'));
    expect(
      screen.getByText(/Already saved to the target of command-1 as version 9/),
    ).toBeInTheDocument();
  });

  it('ADW-20 names the target and the reason of a refusal and offers no retry', () => {
    const { regions } = show(refused);
    expect(regions.alert).toHaveTextContent(
      'Not saved to the target of command-1: the limit changed.',
    );
    expect(queryRetryButton()).not.toBeInTheDocument();
  });

  it('ADW-21 ADW-27 ADW-28 retries the same change only on request, with the keyboard from the outcome that has focus', async () => {
    const { onRetry, user } = show(unconfirmed);
    expect(onRetry).not.toHaveBeenCalled();
    await user.tab();
    expect(retryButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onRetry.mock.calls).toEqual([[command]]);
  });

  it('ADW-21 ADW-24 ADW-27 while the retry is sent keeps the message and the focus of its button, and focuses the message when it is unclear again', async () => {
    const { regions, user, become } = show(unconfirmed);
    await user.click(retryButton());
    become({ ...unconfirmed, isRetrying: true });
    expect(retryButton()).toHaveFocus();
    expect(retryButton()).toHaveAttribute('aria-disabled', 'true');
    expect(regions.status).toHaveTextContent('Saving…');
    become(unconfirmed);
    expect(
      screen.getByText(/may or may not/).closest('[tabindex="-1"]'),
    ).toHaveFocus();
    expect(regions.status).toBeEmptyDOMElement();
  });

  it('ADW-21 says what leaving loses and nothing about making another change', () => {
    const { regions } = show(unconfirmed);
    expect(regions.alert).toHaveTextContent(
      'Leaving or reloading this page drops this retry.',
    );
    expect(regions.alert).not.toHaveTextContent('another change');
  });
});
