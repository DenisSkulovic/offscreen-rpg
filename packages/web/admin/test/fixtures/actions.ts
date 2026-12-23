import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

export const REASON = 'Test';

export const amountField = () =>
  screen.getByLabelText('New lifetime limit (USD)');

export const reasonField = () => screen.getByLabelText('Reason');

export const submitButton = () =>
  screen.getByText('Set limit', { selector: 'button' });

/** Puts a value into a field in one step: typing itself is not what these cases prove. */
export async function paste(user: UserEvent, field: Element, value: string) {
  await user.click(field);
  await user.paste(value);
}

export async function fillDraft(user: UserEvent, amount: string) {
  await paste(user, amountField(), amount);
  await paste(user, reasonField(), REASON);
}

export async function submitDraft(user: UserEvent, amount: string) {
  await fillDraft(user, amount);
  await user.click(submitButton());
}

export async function changeFreeze(
  user: UserEvent,
  action: 'Freeze' | 'Unfreeze',
  reason: string,
) {
  await user.click(
    await screen.findByText(`${action} spending`, { selector: 'button' }),
  );
  const dialog = within(await screen.findByRole('dialog'));
  await paste(user, dialog.getByLabelText('Reason'), reason);
  await user.click(dialog.getByText(action, { selector: 'button' }));
}
