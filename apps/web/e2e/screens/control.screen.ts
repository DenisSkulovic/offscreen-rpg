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
    saved: page.getByText(/^Saved to/),
  };
}
