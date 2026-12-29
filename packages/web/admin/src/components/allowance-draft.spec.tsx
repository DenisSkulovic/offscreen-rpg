import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  amountField,
  fillDraft,
  paste,
  reasonField,
  submitButton,
} from '../../test/fixtures/actions';
import { ACCOUNT_ID } from '../../test/fixtures/usage';
import { AllowanceDraft, type AllowanceDraftProps } from './allowance-draft';

const draft = (props: Partial<AllowanceDraftProps> = {}) => (
  <AllowanceDraft
    target={{ mode: 'live', accountId: ACCOUNT_ID, expectedVersion: '7' }}
    limitMicrousd="50000000"
    countedMicrousd="2500000"
    availability="ready"
    isLocked={false}
    onSubmit={vi.fn()}
    {...props}
  />
);

function show(props: Partial<AllowanceDraftProps> = {}) {
  const onSubmit = vi.fn<AllowanceDraftProps['onSubmit']>();
  const { rerender } = render(draft({ onSubmit, ...props }));
  return {
    onSubmit,
    user: userEvent.setup(),
    become: (availability: AllowanceDraftProps['availability']) => {
      rerender(draft({ onSubmit, availability, isLocked: true }));
    },
  };
}

const WHY_AMOUNT = 'Enter a plain amount with at most 6 decimal places.';
const WHY_REASON = 'Enter a reason: one short line of plain text.';
const confirmation = () =>
  screen.getByRole('checkbox', { name: /Those amounts remain owed/ });

describe('AllowanceDraft', () => {
  it('ADW-13 ADW-14 pressed while incomplete, says at each field what is missing, focuses the first and sends nothing', async () => {
    const { user, onSubmit } = show();
    expect(reasonField()).toHaveValue('');
    expect(reasonField()).toBeRequired();
    await user.click(submitButton());
    expect(amountField()).toBeInvalid();
    expect(amountField()).toHaveFocus();
    expect(amountField()).toHaveAccessibleDescription(
      `The whole lifetime limit, not an amount to add. ${WHY_AMOUNT}`,
    );
    expect(reasonField()).toBeInvalid();
    expect(reasonField()).toHaveAccessibleDescription(
      `Recorded with the change. ${WHY_REASON}`,
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('ADW-14 the messages follow what is typed once the button was pressed, and say nothing before', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '1,5');
    expect(amountField()).toBeValid();
    await user.click(submitButton());
    expect(amountField()).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent(WHY_AMOUNT);
    await user.clear(amountField());
    await paste(user, amountField(), '15');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.clear(reasonField());
    await paste(user, reasonField(), '   ');
    expect(screen.getByRole('alert')).toHaveTextContent(WHY_REASON);
    await user.keyboard('{Enter}');
    expect(reasonField()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('ADW-12 ADW-13 sends the target it was given with the exact amount and the reason', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '12.000001');
    await user.click(submitButton());
    expect(onSubmit.mock.calls[0]?.[0].body).toEqual({
      mode: 'live',
      accountId: ACCOUNT_ID,
      expectedVersion: '7',
      limitMicrousd: '12000001',
      reason: 'Test',
    });
  });

  it('ADW-80 does not blame the decimal places of an amount that is too large', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '9'.repeat(30));
    await user.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This amount is too large.',
    );
  });

  it('ADW-27 confirms and submits with the keyboard', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '1');
    await user.tab();
    expect(confirmation()).toHaveFocus();
    await user.keyboard(' ');
    await user.click(reasonField());
    await user.keyboard('{Enter}');
    expect(onSubmit.mock.calls[0]?.[0].body).toMatchObject({
      limitMicrousd: '1000000',
    });
  });

  it('ADW-18 gives every new change a new ID', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '10');
    await user.click(submitButton());
    await user.click(submitButton());
    const [first, second] = onSubmit.mock.calls;
    expect(first?.[0].commandId).toBeTruthy();
    expect(second?.[0].commandId).not.toBe(first?.[0].commandId);
  });

  it('ADW-15 previews what remains and sends a limit below what is counted only once that is confirmed', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '1');
    expect(screen.getByText(/-\$1\.50/)).toHaveTextContent('not a reservation');
    await user.click(submitButton());
    expect(confirmation()).toBeInvalid();
    expect(confirmation()).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Confirm this, or enter a higher limit.',
    );
    await user.click(confirmation());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Another amount is another limit: what was confirmed no longer is.
    await paste(user, amountField(), '.5');
    expect(confirmation()).not.toBeChecked();
    await user.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(confirmation());
    await user.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('ADW-84 says the limit it changes from and to, once the amount is accepted', async () => {
    const { user } = show();
    expect(screen.queryByText(/from \$50\.00/)).not.toBeInTheDocument();
    await fillDraft(user, '1500');
    expect(
      screen.getByText('Lifetime limit from $50.00 to $1,500.00.'),
    ).toBeInTheDocument();
  });

  it('ADW-84 says in words that there is no limit to change from', async () => {
    const { user } = show({
      limitMicrousd: undefined,
      countedMicrousd: undefined,
    });
    await fillDraft(user, '500');
    expect(
      screen.getByText(
        'No lifetime limit is set in this mode yet. The first one will be $500.00.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument();
  });

  it('ADW-17 sends nothing while no new change may start, and says when one may', async () => {
    const { user, onSubmit } = show({ availability: 'stale' });
    await fillDraft(user, '12');
    expect(submitButton()).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'The limit can be changed once the figures are read again.',
      ),
    ).toBeInTheDocument();
  });

  it('ADW-70 the button keeps its name and the focus while the change is sent', async () => {
    const { user, become } = show();
    await fillDraft(user, '12');
    await user.click(submitButton());
    become('sending');
    expect(submitButton()).toHaveFocus();
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText(/can be changed once/)).not.toBeInTheDocument();
  });

  it('ADW-57 a draft in doubt cannot be edited or sent', async () => {
    const { user, onSubmit, become } = show();
    await fillDraft(user, '12');
    become('unconfirmed');
    expect(amountField()).toBeDisabled();
    expect(reasonField()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    fireEvent.submit(screen.getByRole('form'));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
