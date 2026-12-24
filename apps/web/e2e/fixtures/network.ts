// The network between a person's browser and the application.
import type { Page } from '@playwright/test';

/** The next POST to the address arrives and is acted on, but its answer never reaches the page. */
export async function loseAnswer(page: Page, address: string): Promise<void> {
  let lost = false;
  await page.route(address, async (route) => {
    if (lost || route.request().method() !== 'POST') {
      return route.fallback();
    }
    lost = true;
    await route.fetch();
    return route.abort('connectionreset');
  });
}
