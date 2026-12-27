import { loseAnswer } from '../fixtures/network';
import { choose, failingPrompt } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { paragraphsOf, passageText } from '../screens/story.screen';

test('a chosen option is answered with the next passage', async ({ go }) => {
  const now = await go.toStory();
  await now.options.first().click();
  // The scripted model numbers its replies, so only a continuation has this heading.
  await expect(now.heading(/^Dolor sit amet/)).toBeVisible();
  await expect(now.options.first()).toBeEnabled();
});

test('a passage published elsewhere appears without a reload', async ({
  go,
  reader,
}) => {
  const now = await go.toStory();
  const next = await choose(reader.api, now.story.storyId, 1);
  await expect(now.heading(next.title)).toBeVisible();
  await expect(passageText(now.passage)).toHaveText(paragraphsOf(next.text));
});

test('a step that failed is written when tried again', async ({ page, go }) => {
  const now = await go.toStory({ prompt: failingPrompt('continuation') });
  await now.options.first().click();
  const next = page.getByRole('region', { name: 'The next passage' });
  await expect(next.getByText('the story is unchanged')).toBeVisible();
  await now.tryAgain.click();
  await expect(now.heading(/^Dolor sit amet/)).toBeVisible();
});

test('a choice whose answer is lost is answered with the next passage', async ({
  page,
  go,
}) => {
  const now = await go.toStory();
  const answer = await loseAnswer(page, '**/choice');
  await now.options.first().click();
  await answer.lost;
  await expect(now.heading(/^Dolor sit amet/)).toBeVisible();
});
