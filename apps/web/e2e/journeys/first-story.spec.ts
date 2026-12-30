// The one journey through the interface from start to end (docs/product/scenarios/one-word-story.md).
import { expect, test } from '../fixtures/test';
import { journalScreen } from '../screens/journal.screen';
import { startedStoryScreen } from '../screens/started-story.screen';
import { passageText, storyScreen } from '../screens/story.screen';

test('a one-word prompt begins a story that is read, continued and found again', async ({
  page,
  go,
}) => {
  test.setTimeout(30_000);
  const form = await go.toNewStory({ premise: 'BAH' });
  await form.begin.click();
  await expect(page).toHaveTitle('Your story is set up · Storyhand');
  await startedStoryScreen(page).openSetUp.click();
  await expect(page).toHaveTitle('Story · Storyhand');

  const now = storyScreen(page);
  await now.writeFirst.click();
  await expect(now.options.first()).toBeVisible();
  const opening = await passageText(now.passage).allInnerTexts();
  // The scripted Storyteller gives each passage a scene, and its first option a look.
  await expect(page.getByTestId('surroundings')).toBeVisible();
  await expect(now.options.first()).toHaveAttribute(
    'data-tone',
    /^(amber|blue|green)$/,
  );
  await now.options.first().click();
  await expect(passageText(now.passage)).not.toHaveText(opening);

  await page.getByRole('link', { name: 'Journal' }).click();
  await journalScreen(page).open(1).click();
  await expect(passageText(page.getByRole('article'))).toHaveText(opening);
});
