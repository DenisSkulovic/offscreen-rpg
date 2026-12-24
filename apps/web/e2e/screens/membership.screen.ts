// Screen: the membership page, and the pages of the payment service it leads to (`support/stripe.ts`).
import type { Page } from '@playwright/test';

export const membershipScreen = (page: Page) => ({
  subscribe: page.getByRole('button', { name: 'Subscribe' }),
  manage: page.getByRole('button', { name: 'Manage membership' }),
});

export const paymentScreen = (page: Page) => ({
  pay: page.getByRole('button', { name: 'Pay' }),
  back: page.getByRole('link', { name: 'Back' }),
});

export const portalScreen = (page: Page) => ({
  cancel: page.getByRole('button', { name: 'Cancel membership' }),
  back: page.getByRole('link', { name: 'Back' }),
});
