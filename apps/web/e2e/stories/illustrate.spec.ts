import { expect, test } from '../fixtures/test';

test('a passage is illustrated on request', async ({ go }) => {
  const now = await go.toStory();
  await now.illustrate.click();
  await expect(now.illustration).toBeVisible();
  // The image itself arrived, not only its element.
  await expect
    .poll(() =>
      now.illustration.evaluate(
        (image: HTMLImageElement) => image.naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
  await expect(now.options.first()).toBeEnabled();
});
