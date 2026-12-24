import { choose } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { passageText } from '../screens/story.screen';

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
  await expect(passageText(now.passage)).toHaveText(next.text);
});
