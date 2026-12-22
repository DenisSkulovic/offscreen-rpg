// Shared browser steps of the T02 specs. Names are the accessible names of the package screens.
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expect } from './test';

/**
 * No funding provider exists (`apps/worker/src/roles/story-play.ts`): every writer admission is refused.
 * A `fixme` carrying this text cannot pass until a test-owned funding seam exists.
 */
export const FUNDING = '[BLOCKED: test-owned funding seam]';

export const modelCalls = (modelLog: string) =>
  readFileSync(modelLog, 'utf8').split('\n').filter(Boolean).length;

const newStoryPath = (scripted: boolean) =>
  scripted ? '/stories/new?scripted=true' : '/stories/new';

export const premiseBox = (page: Page) =>
  page.getByRole('textbox', { name: 'What is your story about?' });
/** The start control. */
export const startButton = (page: Page) =>
  page.getByRole('button', { name: 'Begin' });
/** The explicit Open the start status offers once the story is playable. */
export const openLink = (page: Page) =>
  page.getByRole('link', { name: 'Open', exact: true });

/** The start control is enabled once the server has reported the start offer; no amount is shown (STW-34). */
async function offerReady(page: Page): Promise<void> {
  await expect(startButton(page)).toBeEnabled();
  await expect(page.getByText(/\$/)).toHaveCount(0);
}

export async function writePrompt(
  page: Page,
  prompt = 'A lighthouse keeper hears a second bell.',
  scripted = true,
): Promise<void> {
  await page.goto(newStoryPath(scripted));
  await premiseBox(page).fill(prompt);
  await offerReady(page);
}

/** A passage as read: its heading and its paragraphs, without options or links (SPW-1, SPW-28). */
export async function passageText(passage: Locator): Promise<string> {
  const heading = await passage.getByRole('heading').first().innerText();
  const paragraphs = await passage.getByRole('paragraph').allInnerTexts();
  return [heading, ...paragraphs].join('\n');
}

/** One Journal entry: the list item headed by that passage's heading (SPW-28). */
export const journalEntry = (page: Page, heading: string) =>
  page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name: heading }) });

/** The premise for which the scripted writer writes two documents (`infra/development/scripted-model.mjs`). */
export const DOCUMENTS_PREMISE = 'The keeper keeps two notebooks.';

/** The scripted writer's opening passage heading. */
export const OPENING_TITLE = 'Passage 1';

/** Starts the story the form describes and waits for its opening passage. */
export async function startAndOpen(page: Page): Promise<void> {
  await startButton(page).click();
  await page.waitForURL(/\/stories\/starts\//);
  // The status is read at backing-off intervals (STW-26), so the link may appear one read later.
  await expect(openLink(page)).toBeVisible({ timeout: 30_000 });
  await openLink(page).click();
  await expect(
    page.getByRole('article').getByRole('heading', { name: OPENING_TITLE }),
  ).toBeVisible();
}

/** Records every POST that starts a story. */
export function startPosts(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/stories'
    ) {
      urls.push(request.url());
    }
  });
  return urls;
}
