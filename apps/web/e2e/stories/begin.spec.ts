import { loseAnswer } from '../fixtures/network';
import { failingPrompt, PREMISE } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { startedStoryScreen } from '../screens/started-story.screen';
import { storyScreen } from '../screens/story.screen';
import { readBrokenWords } from '../support/page-checks';
import { PREPARED_STARTER } from '../support/starter-content';

test('a setup that failed is written when tried again', async ({
  page,
  go,
}) => {
  const form = await go.toNewStory({ premise: failingPrompt('setup') });
  await form.begin.click();
  const started = startedStoryScreen(page);
  await started.retrySetup.click();
  await expect(started.openSetUp).toBeVisible();
});

test('a first passage that failed is written when tried again, after the one setup', async ({
  page,
  go,
}) => {
  const form = await go.toNewStory({ premise: failingPrompt('opening') });
  await form.begin.click();
  await startedStoryScreen(page).openSetUp.click();
  const now = storyScreen(page);
  await now.writeFirst.click();
  await now.tryAgain.click();
  await expect(now.options.first()).toBeVisible();
});

test('a start whose answer is lost begins one story', async ({ page, go }) => {
  const form = await go.toNewStory();
  const answer = await loseAnswer(page, '**/api/stories');
  await form.begin.click();
  await answer.lost;
  await expect(startedStoryScreen(page).openSetUp).toBeVisible();
  await go.toMyStories();
  await expect(page.getByRole('heading', { name: PREMISE })).toHaveCount(1);
});

test('a story begins with the chosen storyteller', async ({ page, go }) => {
  const form = await go.toNewStory();
  await form.chooseStoryteller('The Observer');
  await form.begin.click();
  await expect(startedStoryScreen(page).openSetUp).toBeVisible();
  await go.toMyStories();
  await expect(page.getByText('The Observer')).toBeVisible();
});

test('a story begins from a ready-made prompt', async ({ page, go }) => {
  const form = await go.toNewStory({ premise: '' });
  await form.chooseStarter('The last lighthouse keeper');
  await expect(form.premise).toHaveValue(/lighthouse/i);
  await form.begin.click();
  await expect(startedStoryScreen(page).openSetUp).toBeVisible();
});

test('a story begins from a prepared setup, read first and at no cost', async ({
  visit,
}) => {
  // With nothing left to spend, so a start that cost anything would be refused.
  const { page, go } = await visit({ allowance: 'used up' });
  const form = await go.toFilledNewStory({ premise: '' });
  await form.openStarters();
  const starters = page.getByRole('dialog', { name: 'Starters' });
  const { title, prompt, document } = PREPARED_STARTER;
  await starters.getByRole('button', { name: title }).click();
  await starters.getByRole('button', { name: 'Read the setup' }).click();
  await expect(starters.getByText(document)).toBeVisible();
  await starters.getByRole('button', { name: 'Select' }).click();
  await expect(form.premise).toHaveValue(prompt);
  await form.begin.click();
  await startedStoryScreen(page).openSetUp.click();
  await expect(storyScreen(page).writeFirst).toBeVisible();
});

test('the titles of the starters are read whole beside what is said of them', async ({
  page,
  go,
}) => {
  const form = await go.toNewStory({ premise: '' });
  await form.openStarters();
  const listed = page
    .getByRole('dialog', { name: 'Starters' })
    .getByRole('listitem');
  await expect(
    listed.filter({ hasText: 'Prepared setup' }).first(),
  ).toBeVisible();
  expect(await readBrokenWords(listed)).toEqual([]);
});

test('a prompt changed after choosing a starter keeps its setup, and the story asks what to do', async ({
  page,
  go,
}) => {
  const form = await go.toNewStory({ premise: '' });
  await form.chooseStarter(PREPARED_STARTER.title);
  await form.premise.fill('A clockmaker who has never seen the sea.');
  await form.begin.click();
  await startedStoryScreen(page).openSetUp.click();
  await expect(storyScreen(page).keepSetup).toBeVisible();
});

test('a used-up allowance begins no story', async ({ visit }) => {
  const { page, go } = await visit({ allowance: 'used up' });
  const form = await go.toFilledNewStory();
  await expect(page.getByText('Your allowance is used up.')).toBeVisible();
  await expect(form.begin).toBeDisabled();
  await go.toHome();
  await expect(page.getByText('No stories yet')).toBeVisible();
});

test('a link away from an unfinished prompt asks first', async ({
  page,
  go,
}) => {
  const form = await go.toNewStory({ premise: 'A tide that never turns.' });
  const link = (name: string) =>
    page.getByRole('banner').getByRole('link', { name, exact: true });
  const questions: string[] = [];
  page.on('dialog', async (question) => {
    questions.push(question.message());
    await (questions.length === 1 ? question.dismiss() : question.accept());
  });
  await link('New story').click();
  await link('Home').click();
  await expect(form.premise).toHaveValue('A tide that never turns.');
  expect(questions).toEqual([
    'Your Story Prompt is not saved to your account. Leave anyway?',
  ]);
  await link('Storyhand').click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Home' }),
  ).toBeVisible();
  expect(questions).toHaveLength(2);
});
