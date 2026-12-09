// W6-11 T02 case 2. NOT RUN. Money-record readback is not authored (needs database readback grants).
import {
  beginButton,
  modelCalls,
  quotePrepared,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

test('a prepared launch opens without a model call', async ({
  page,
  sessions,
  stack,
}) => {
  await sessions.signIn(page);
  const before = modelCalls(stack.modelLog);
  await quotePrepared(page, true);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
  expect(modelCalls(stack.modelLog)).toBe(before);
});

test('concurrent replays of one launch key give one story', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quotePrepared(page, true);
  const sent = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      request.url().includes('/api/stories/launches/'),
  );
  await beginButton(page).click();
  const put = await sent;
  await expect(
    page.getByRole('link', { name: 'Open first scene' }),
  ).toBeVisible();
  const replay = async () =>
    page.request.put(put.url(), {
      headers: await put.allHeaders(),
      data: put.postData() ?? '',
    });
  for (const response of await Promise.all([replay(), replay()])) {
    expect(response.ok()).toBe(true);
  }
  await page.goto('/stories');
  await expect(
    page.getByRole('main').getByText('The Bell Beneath the Tide'),
  ).toHaveCount(1);
});
