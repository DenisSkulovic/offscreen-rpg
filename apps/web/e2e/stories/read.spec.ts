import { expect, test } from '../fixtures/test';
import { paragraphsOf, passageText } from '../screens/story.screen';

test('the Journal opens an earlier passage in its published text', async ({
  page,
  go,
}) => {
  const journal = await go.toJournal({ passages: 2 });
  await journal.open(1).click();
  await expect(passageText(page.getByRole('article'))).toHaveText(
    paragraphsOf(journal.story.passages[0]?.text ?? 'the first passage'),
  );
});

test('the Archive opens a document the story wrote', async ({ page, go }) => {
  const archive = await go.toArchive();
  await archive.documents.first().click();
  await expect(archive.document).toContainText('Revision');
  await page.goBack();
  await expect(archive.document).toHaveCount(0);
  await page.goForward();
  await expect(archive.document).toContainText('Revision');
});

test('on a phone an Archive document takes the place of the list', async ({
  page,
  go,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const archive = await go.toArchive();
  const tapped = archive.documents.first();
  await tapped.click();
  await expect(archive.heading).toBeInViewport();
  await expect(archive.heading).toBeFocused();
  await expect(archive.list).toBeHidden();
  await archive.back.click();
  await expect(tapped).toBeInViewport();
  await expect(tapped).toBeFocused();
});

test('a story of someone else is not available', async ({ go, visit }) => {
  const { story } = await go.toStory();
  const other = await visit({ name: 'Someone else' });
  await other.page.goto(`/stories/${story.storyId}`);
  await expect(
    other.page.getByRole('heading', { name: /not available|not found/i }),
  ).toBeVisible();
  await expect(other.page.getByRole('article')).toHaveCount(0);
});
