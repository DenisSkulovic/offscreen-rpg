import { expect, test } from '../fixtures/test';
import { journalScreen } from '../screens/journal.screen';
import { passageText } from '../screens/story.screen';

test('a story reaches its end, and is still read', async ({ page, go }) => {
  const now = await go.toStory();
  // Every scripted passage offers this one intention, and choosing it ends the story.
  await now.options.filter({ hasText: 'Finis fabulae' }).click();
  const ended = page
    .getByRole('paragraph')
    .filter({ hasText: 'The story has ended.' });
  await expect(ended).toBeVisible();
  await expect(now.options).toHaveCount(0);

  await page.reload();
  await expect(ended).toBeVisible();
  await expect(now.options).toHaveCount(0);

  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(journalScreen(page).entry(2)).toContainText(
    'The story ended here.',
  );
  await journalScreen(page).open(2).click();
  await expect(passageText(page.getByRole('article')).first()).toBeVisible();

  await go.toHome();
  await expect(page.getByRole('link', { name: 'Read it' })).toBeVisible();

  await go.toMyStories();
  await page
    .getByRole('region', { name: 'Ended stories' })
    .getByRole('link', { name: 'Read' })
    .click();
  await expect(ended).toBeVisible();
});
