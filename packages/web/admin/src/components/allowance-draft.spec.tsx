import { render, screen } from '@testing-library/react';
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

function show(props: Partial<AllowanceDraftProps> = {}) {
  const onSubmit = vi.fn<AllowanceDraftProps['onSubmit']>();
  render(
    <AllowanceDraft
      target={{ mode: 'live', accountId: ACCOUNT_ID, expectedVersion: '7' }}
      countedMicrousd="2500000"
      locked={false}
      pending={false}
      canStart
      onSubmit={onSubmit}
      {...props}
    />,
  );
  return { onSubmit, user: userEvent.setup() };
}

describe('AllowanceDraft', () => {
  it('ADW-14 the reason starts empty and is required', async () => {
    const { user } = show();
    expect(reasonField()).toHaveValue('');
    expect(reasonField()).toBeRequired();
    await paste(user, amountField(), '12');
    expect(submitButton()).toBeDisabled();
    await paste(user, reasonField(), '   ');
    expect(reasonField()).toHaveAccessibleDescription(
      'Recorded with the change. Enter a reason.',
    );
    expect(submitButton()).toBeDisabled();
    // Emptied again, it only keeps the change from being sent.
    await user.clear(reasonField());
    await user.keyboard('{Enter}');
    expect(reasonField()).not.toHaveAttribute('aria-invalid');
    expect(reasonField()).toHaveAccessibleDescription(
      'Recorded with the change.',
    );
  });

  it('ADW-13 says why an amount cannot be sent and keeps it from being sent', async () => {
    const { user } = show();
    await fillDraft(user, '1,5');
    expect(amountField()).toBeInvalid();
    expect(amountField()).toHaveAccessibleDescription(
      'The whole lifetime limit, not an amount to add. Enter a plain amount with at most 6 decimal places.',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/^Enter a plain/);
    expect(submitButton()).toBeDisabled();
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

  it('ADW-27 confirms and submits with the keyboard', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '1');
    await user.tab();
    expect(
      screen.getByRole('checkbox', { name: /Those amounts remain owed/ }),
    ).toHaveFocus();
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

  it('ADW-15 ADW-16 previews what remains and asks to confirm a limit below what is counted', async () => {
    const { user, onSubmit } = show();
    await fillDraft(user, '1');
    expect(screen.getByText(/-\$1\.50/)).toHaveTextContent('not a reservation');
    expect(submitButton()).toBeDisabled();
    const confirmation = () =>
      screen.getByRole('checkbox', { name: /Those amounts remain owed/ });
    await user.click(confirmation());
    expect(submitButton()).toBeEnabled();
    // Another amount is another limit: what was confirmed no longer is.
    await paste(user, amountField(), '.5');
    expect(confirmation()).not.toBeChecked();
    expect(submitButton()).toBeDisabled();
    await user.click(confirmation());
    await user.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('ADW-17 sends nothing while no new change may start', async () => {
    const { user } = show({ canStart: false });
    await fillDraft(user, '12');
    expect(submitButton()).toBeDisabled();
  });

  it('ADW-21 a locked draft cannot be edited', () => {
    show({ locked: true, canStart: false });
    expect(amountField()).toBeDisabled();
    expect(reasonField()).toBeDisabled();
  });
});
