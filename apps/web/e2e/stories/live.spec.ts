import { expect, test } from '../fixtures/test';

const EVENTS = '**/api/stories/*/events*';

test('a lost live stream is stated until the browser has it back', async ({
  page,
  go,
}) => {
  await page.route(EVENTS, (route) => route.abort('connectionreset'));
  const now = await go.toStory();
  await expect(now.updatesLost).toBeVisible();
  await expect(now.passage).toBeVisible();
  await page.unroute(EVENTS);
  // The browser itself tries again after about three seconds.
  await expect(now.updatesLost).toBeHidden({ timeout: 10_000 });
});
