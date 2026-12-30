import { arrangeStory } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import {
  readBarriers,
  readOverflow,
  readTabFaults,
} from '../support/page-checks';

// SPW-126, and the whole way of a picture that a passage offers: only a browser lays out its sizes.
test('an offered picture is asked for and drawn by keyboard, at 320 px and enlarged', async ({
  page,
  reader,
}) => {
  // The scripted writer's opening offers the picture "The lamp".
  const story = await arrangeStory(reader);
  // On a slow device the page changes while it starts; the line has to stay the same control.
  const browser = await page.context().newCDPSession(page);
  await browser.send('Emulation.setCPUThrottlingRate', { rate: 3 });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/stories/${story.storyId}`);
  const line = page.getByRole('button', { name: 'The lamp' });
  await expect(line).toBeEnabled();
  expect(await readTabFaults(page)).toEqual([]);
  await browser.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await line.focus();
  await page.keyboard.press('Enter');
  const frame = page.getByRole('group', { name: 'The lamp' });
  await expect(frame).toBeFocused();
  const picture = frame.getByRole('img', { name: 'The lamp' });
  // The image itself arrived, not only its element.
  await expect
    .poll(() =>
      picture.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(await readOverflow(page)).toBe(0);
  expect(await readBarriers(page)).toEqual([]);
  await page.evaluate(() => {
    document.documentElement.dataset.art = 'off';
  });
  await expect(frame).toBeHidden();
});
