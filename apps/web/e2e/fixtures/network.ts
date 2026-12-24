// The network between a person's browser and the application.
import type { Page } from '@playwright/test';

/**
 * The next POST to the address arrives and is acted on, but its answer never reaches the page.
 * The case awaits `lost` after it acts, so that it cannot pass without the loss.
 */
export async function loseAnswer(page: Page, address: string) {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  let lost = false;
  await page.route(address, async (route) => {
    if (lost || route.request().method() !== 'POST') {
      return route.fallback();
    }
    lost = true;
    await route.fetch();
    await route.abort('connectionreset');
    resolve(undefined);
  });
  return { lost: promise };
}
