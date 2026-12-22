// Acceptance journey of ILL-E1, scripted mode, no live model and no paid call: a participant asks for the
// illustration of a published passage, sees it pending, then sees the image; reading and choosing stay open.
import { readMe } from '../support/api';
import { fundUser } from '../support/funding';
import {
  openLink,
  startButton,
  startPosts,
  writePrompt,
  OPENING_TITLE,
  CONTINUATION_TITLE,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

test('a passage is illustrated while the story stays readable and playable', async ({
  browser,
  page,
  sessions,
  stack,
}) => {
  test.setTimeout(120_000);
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  startPosts(page);
  await writePrompt(page, 'A lighthouse keeper hears a second bell.');
  await startButton(page).click();
  await page.waitForURL(/\/stories\/starts\/[^/]+$/);
  await expect(openLink(page)).toBeVisible({ timeout: 30_000 });
  await openLink(page).click();
  await expect(
    page.getByRole('heading', { name: OPENING_TITLE }),
  ).toBeVisible();
  const storyId = /\/stories\/(?:[^/]+\/)?([^/?#]+)$/.exec(
    new URL(page.url()).pathname,
  )?.[1];
  expect(storyId, 'story id in the URL').toBeTruthy();

  const offer = page.getByRole('button', { name: 'Illustrate this passage' });
  await expect(offer).toBeVisible();
  await expect(page.getByText(/\$/)).toHaveCount(0);
  await offer.click();

  await expect(page.getByText('Illustration pending')).toBeVisible();
  // Reading and choosing are not blocked while it is pending.
  await expect(
    page.getByRole('article').getByRole('paragraph').first(),
  ).toBeVisible();
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(choices.first()).toBeEnabled();

  const image = page.getByRole('img', { name: 'Illustration of passage 1' });
  await expect(image).toBeVisible({ timeout: 90_000 });
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole('article').getByRole('paragraph').first(),
  ).toBeVisible();
  await expect(choices.first()).toBeEnabled();
  await choices.first().click();
  await expect(
    page.getByRole('heading', { name: CONTINUATION_TITLE }),
  ).toBeVisible({
    timeout: 60_000,
  });

  // Access: the owner reads it; no session gets 401 and another user's session (with that user's own tag) gets 404.
  const at = (tag: string) =>
    `${stack.origin}/api/stories/${storyId ?? ''}/passages/1/illustration?owner=${encodeURIComponent(tag)}`;
  const mine = (await readMe(page.request)).ownerTag;
  const owned = await page.request.get(at(mine));
  expect(owned.status()).toBe(200);
  expect(owned.headers()['content-type']).toBe('image/png');
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(at(mine))).status()).toBe(401);
  await anonymous.close();
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await sessions.signIn(otherPage, { name: 'Someone else' });
  const theirs = (await readMe(other.request)).ownerTag;
  expect((await other.request.get(at(theirs))).status()).toBe(404);
  await other.close();
});
