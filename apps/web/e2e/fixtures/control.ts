// Go, as the operator: the pages of Control.
import { expect, type Page } from '@playwright/test';
import { accountScreen, accountsScreen } from '../screens/control.screen';
import { openPage } from './go';
import type { Person } from './people';

export class Control {
  constructor(private readonly page: Page) {}

  async toAccounts() {
    await openPage(this.page, '/control');
    return accountsScreen(this.page);
  }

  /** A person's account, once its figures are read and may be changed. */
  async toAccount({ userId }: Person) {
    await openPage(this.page, `/control/${userId}`);
    const screen = accountScreen(this.page);
    await expect(screen.freeze.open).toBeEnabled();
    return screen;
  }
}
