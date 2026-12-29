import { failingPrompt } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { archiveScreen } from '../screens/archive.screen';

test('a new setup for a changed Story Prompt takes the place of the one before', async ({
  page,
  go,
  reader,
}) => {
  const story = await go.toSetUpStory();
  const read = await reader.api.get(
    `/api/stories/${story.storyId}/passages/0/library`,
  );
  // The document that another setup does not write again; the one at hand it does.
  const earlier = /ipsum-places[\w-]*\.md/.exec(await read.text())?.[0] ?? '';
  expect(earlier).not.toBe('');

  await story.prompt.fill(failingPrompt('setup'));
  await story.saveChange.click();
  await story.newSetup.click();
  await story.tryAgain.click();
  await expect(story.writeFirst).toBeEnabled();

  await story.readSetup.click();
  const archive = archiveScreen(page);
  await expect(archive.documents).toHaveCount(2);
  await expect(archive.documents.filter({ hasText: earlier })).toHaveCount(0);
  await archive.documents.filter({ hasText: 'lorem-notes.md' }).click();
  await expect(
    page.getByText('This document has no earlier versions.'),
  ).toBeVisible();
});
