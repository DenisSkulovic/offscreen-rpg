import { loseAnswer } from '../fixtures/network';
import { failingPrompt } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { startedStoryScreen } from '../screens/started-story.screen';

test('an opening that failed is written when tried again', async ({
  page,
  go,
}) => {
  const form = await go.toNewStory({ premise: failingPrompt('opening') });
  await form.begin.click();
  const started = startedStoryScreen(page);
  await started.retryOpening.click();
  await expect(started.open).toBeVisible();
});

test('a start whose answer is lost begins one story', async ({ page, go }) => {
  const form = await go.toNewStory();
  const answer = await loseAnswer(page, '**/api/stories');
  await form.begin.click();
  await answer.lost;
  await expect(startedStoryScreen(page).open).toBeVisible();
  // Home offers to continue only when there is exactly one story.
  await go.toHome();
  await expect(page.getByRole('link', { name: 'Continue' })).toBeVisible();
});

test('a story begins with the chosen storyteller', async ({ page, go }) => {
  const form = await go.toNewStory();
  await form.chooseStoryteller('The Observer');
  await form.begin.click();
  await expect(startedStoryScreen(page).open).toBeVisible();
  await go.toMyStories();
  await expect(page.getByText('The Observer')).toBeVisible();
});

test('a story begins from a ready-made prompt', async ({ page, go }) => {
  const form = await go.toNewStory({ premise: '' });
  await form.choosePreset('The last lighthouse keeper');
  await expect(form.premise).toHaveValue(/lighthouse/i);
  await form.begin.click();
  await expect(startedStoryScreen(page).open).toBeVisible();
});

test('a used-up allowance begins no story', async ({ visit }) => {
  const { page, go } = await visit({ allowance: 'used up' });
  const form = await go.toNewStory();
  await form.begin.click();
  await expect(
    page.getByText('Your sponsored allowance is not enough for this.'),
  ).toBeVisible();
  await go.toHome();
  await expect(page.getByText('No stories yet')).toBeVisible();
});
