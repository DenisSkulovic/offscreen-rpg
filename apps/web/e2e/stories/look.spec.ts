import type { Page } from '@playwright/test';
import type { Person } from '../fixtures/people';
import { arrangeStory, choose } from '../fixtures/stories';
import { expect, test } from '../fixtures/test';
import { writeLook, type Look, type Scene } from '../support/looks';
import {
  readBarriers,
  readOverflow,
  readTabFaults,
} from '../support/page-checks';
import { passageText } from '../screens/story.screen';

const CAVE: Scene = {
  base: '#0d0b0a',
  second: '#3a2a1c',
  light: '#d9782d',
  direction: 'below',
  spread: 'focused',
  haze: 'faint',
  texture: 'rough',
};
const SNOW: Scene = {
  base: '#eef4fb',
  second: '#9db9d6',
  light: '#ffffff',
  direction: 'above',
  spread: 'soft',
  haze: 'dense',
  texture: 'grainy',
};
/** The hardest that a scene can be on what stands before it: full colors, everything at its most. */
const EXTREME: Look = {
  scene: {
    base: '#000000',
    second: '#ffffff',
    light: '#ff00ff',
    direction: 'around',
    spread: 'soft',
    haze: 'dense',
    texture: 'organic',
  },
  styles: [
    { tone: 'red', glow: true, symbol: 'combat' },
    { tone: 'violet', glow: true, symbol: 'mystery' },
  ],
};

const surroundings = (page: Page) => page.getByTestId('surroundings');
/** The newest look, and how it is drawn. */
const newest = (page: Page) => page.getByTestId('look').last();
const drawn = (page: Page) =>
  newest(page).evaluate((look) => {
    const { backgroundImage, animationName, animationDuration } =
      getComputedStyle(look);
    return { backgroundImage, animationName, animationDuration };
  });
/** The color of a scene's base as a browser names it. */
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;

test('a story page lies in the scene of its passage, and a past passage keeps its own', async ({
  page,
  reader,
  stack,
}) => {
  const story = await arrangeStory(reader, { passages: 2 });
  const { migratorUrl } = stack.funding;
  await writeLook(migratorUrl, story.storyId, 1, { scene: CAVE });
  await writeLook(migratorUrl, story.storyId, 2, { scene: SNOW });
  await page.goto(`/stories/${story.storyId}`);
  await expect(passageText(page.getByRole('article')).first()).toBeVisible();
  expect((await drawn(page)).backgroundImage).toContain(rgb(SNOW.base));
  // The words stand on an opaque sheet, and the scene beside them takes no press.
  const behind = await page.getByRole('article').evaluate((article) => {
    const sheet = article.closest('.bg-background');
    const box = article.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + 4, box.top + 4);
    return {
      color: sheet ? getComputedStyle(sheet).backgroundColor : '',
      hitsArticle: article.contains(hit),
    };
  });
  expect(behind.hitsArticle).toBe(true);
  expect(behind.color).toMatch(/^rgb\(/);
  await page.goto(`/stories/${story.storyId}/history/1`);
  await expect(passageText(page.getByRole('article')).first()).toBeVisible();
  expect((await drawn(page)).backgroundImage).toContain(rgb(CAVE.base));
});

/** Opens the story in a cave, has its next passage written in snow, and tells how that came. */
async function arriveInSnow(page: Page, person: Person, migratorUrl: string) {
  const story = await arrangeStory(person);
  await writeLook(migratorUrl, story.storyId, 1, { scene: CAVE });
  await page.goto(`/stories/${story.storyId}`);
  await expect(surroundings(page)).toBeAttached();
  // The page reads the next passage only when its look is written.
  const read = Promise.withResolvers<undefined>();
  await page.route(`**/api/stories/${story.storyId}`, async (route) => {
    await read.promise;
    await route.fallback();
  });
  const next = await choose(person.api, story.storyId, 1);
  await writeLook(migratorUrl, story.storyId, 2, { scene: SNOW });
  read.resolve(undefined);
  await expect(page.getByRole('heading', { name: next.title })).toBeVisible();
  await expect
    .poll(async () => (await drawn(page)).backgroundImage)
    .toContain(rgb(SNOW.base));
  const { animationName, animationDuration } = await drawn(page);
  return { animationName, animationDuration };
}

test('the next passage brings its look, which fades in', async ({
  page,
  reader,
  stack,
}) => {
  expect(await arriveInSnow(page, reader, stack.funding.migratorUrl)).toEqual({
    animationName: 'enter',
    animationDuration: '0.4s',
  });
});

test('where less motion is asked for, the next look is there at once', async ({
  page,
  reader,
  stack,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await arriveInSnow(page, reader, stack.funding.migratorUrl)).toEqual({
    animationName: 'none',
    animationDuration: '0s',
  });
});

test('the extremes of a scene leave the story page usable at 320 px, enlarged and right to left', async ({
  page,
  reader,
  stack,
}) => {
  const story = await arrangeStory(reader);
  await writeLook(stack.funding.migratorUrl, story.storyId, 1, EXTREME);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/stories/${story.storyId}`);
  await expect(surroundings(page)).toBeAttached();
  const options = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(options.first()).toBeEnabled();
  expect(await readBarriers(page)).toEqual([]);
  expect(await readTabFaults(page)).toEqual([]);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
    document.documentElement.dataset.contrast = 'more';
    document.documentElement.dir = 'rtl';
  });
  expect(await readOverflow(page)).toBe(0);
  expect(await readBarriers(page)).toEqual([]);
});

test('forced colors and no art show the story without surroundings', async ({
  page,
  reader,
  stack,
}) => {
  const story = await arrangeStory(reader);
  await writeLook(stack.funding.migratorUrl, story.storyId, 1, EXTREME);
  await page.goto(`/stories/${story.storyId}`);
  const words = passageText(page.getByRole('article')).first();
  await expect(surroundings(page)).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(surroundings(page)).toBeHidden();
  await expect(words).toBeVisible();
  await page.emulateMedia({ forcedColors: 'none' });
  await expect(surroundings(page)).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.art = 'off';
  });
  await expect(surroundings(page)).toBeHidden();
  await expect(words).toBeVisible();
});
