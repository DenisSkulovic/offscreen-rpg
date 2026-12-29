// Screens: Control, where an operator finds an account and changes its spending.
import type { Page } from '@playwright/test';

export const accountsScreen = (page: Page) => ({
  account: (name: string) => page.getByRole('link', { name }),
  /** The account a link led to. */
  opened: accountScreen(page),
});

export function accountScreen(page: Page) {
  const limit = page.getByRole('form', { name: 'Set limit' });
  const freeze = page.getByRole('dialog', { name: 'Freeze spending' });
  const unfreeze = page.getByRole('dialog', { name: 'Unfreeze spending' });
  return {
    name: (name: string) => page.getByText(`Name: ${name}`),
    limit: {
      amount: limit.getByLabel('New lifetime limit (USD)'),
      reason: limit.getByLabel('Reason', { exact: true }),
      set: limit.getByRole('button', { name: 'Set limit' }),
    },
    freeze: {
      open: page.getByRole('button', { name: 'Freeze spending' }),
      reason: freeze.getByLabel('Reason'),
      confirm: freeze.getByRole('button', { name: 'Freeze this account' }),
    },
    unfreeze: {
      open: page.getByRole('button', { name: 'Unfreeze spending' }),
      reason: unfreeze.getByLabel('Reason'),
      confirm: unfreeze.getByRole('button', { name: 'Unfreeze this account' }),
    },
    frozen: page.getByText('This account is frozen.'),
    notFrozen: page.getByText('This account is not frozen.'),
    saved: page.getByText(/^Saved to/),
    alreadySaved: page.getByText(/^Already saved to/),
    notConfirmed: page.getByText(/may or may not have been saved/),
    retry: page.getByRole('button', { name: 'Retry the same change' }),
  };
}
