// The way from a new story to its first passage for a participant who reads the setup and changes
// their mind about the Story Prompt (docs/product/experience/story-creation.md#the-setup-is-ready).
import { PREMISE } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { archiveScreen } from '../screens/archive.screen';
import { startedStoryScreen } from '../screens/started-story.screen';
import { storyScreen } from '../screens/story.screen';

const CHANGED = 'A lighthouse keeper answers the second bell.';

test('a setup is read and kept after its Story Prompt changed, and the first passage is written', async ({
  page,
  go,
}) => {
  test.setTimeout(30_000);
  const form = await go.toNewStory();
  await form.begin.click();
  await expect(startedStoryScreen(page).openSetUp).toBeVisible();
  await go.toMyStories();
  await expect(page.getByText('The setup is ready.')).toBeVisible();
  await go.toHome();
  await expect(page.getByText('The setup is ready.')).toBeVisible();
  await page.getByRole('link', { name: 'See the setup' }).click();

  const story = storyScreen(page);
  await story.readSetup.click();
  const archive = archiveScreen(page);
  await archive.documents.first().click();
  await expect(archive.document).toContainText('Revision');
  await page.getByRole('link', { name: 'Back to the story' }).click();

  await story.prompt.fill(CHANGED);
  await story.saveChange.click();
  await expect(story.writeFirst).toBeDisabled();
  await expect(story.writeFirst).toHaveAccessibleDescription(
    'The Story Prompt has changed since the setup was written.',
  );
  await page.reload();
  await expect(story.prompt).toHaveValue(CHANGED);
  await expect(story.writeFirst).toBeDisabled();
  await expect(story.keepSetup).toBeVisible();
  await expect(story.newSetup).toBeVisible();
  await story.undoChange.click();
  await expect(story.prompt).toHaveValue(PREMISE);
  await expect(story.writeFirst).toBeEnabled();

  await story.prompt.fill(CHANGED);
  await story.saveChange.click();
  await story.keepSetup.click();
  await story.writeFirst.click();
  await expect(story.options.first()).toBeVisible();
});
