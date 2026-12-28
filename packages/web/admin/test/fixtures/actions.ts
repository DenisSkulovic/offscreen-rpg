import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

export const REASON = 'Test';

export const amountField = () =>
  screen.getByRole('textbox', { name: 'New lifetime limit (USD)' });

export const reasonField = () =>
  screen.getByRole('textbox', { name: 'Reason' });

export const submitButton = () =>
  screen.getByRole('button', { name: 'Set limit' });

export const freezeButton = (action: 'Freeze' | 'Unfreeze') =>
  screen.getByRole('button', { name: `${action} spending` });

export const findFreezeButton = (action: 'Freeze' | 'Unfreeze') =>
  screen.findByRole('button', { name: `${action} spending` });

/** The open dialog of a freeze change, by its name. */
export const findDialog = (action: 'Freeze' | 'Unfreeze') =>
  screen.findByRole('dialog', { name: `${action} spending` });

export const retryButton = () =>
  screen.getByRole('button', { name: 'Retry the same change' });

export const queryRetryButton = () =>
  screen.queryByRole('button', { name: 'Retry the same change' });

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
  await user.click(await findFreezeButton(action));
  const dialog = within(await findDialog(action));
  await paste(user, dialog.getByRole('textbox', { name: 'Reason' }), reason);
  const confirm = new RegExp(`^${action} (this account|the whole platform)$`);
  await user.click(dialog.getByRole('button', { name: confirm }));
}
