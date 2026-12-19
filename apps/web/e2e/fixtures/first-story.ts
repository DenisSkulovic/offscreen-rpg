// Shared browser steps of the T02 specs. Names are the accessible names of the package screens.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect } from './test';

/**
 * No funding provider exists (`apps/worker/src/roles/story-play.ts`): every writer admission is refused.
 * A `fixme` carrying this text cannot pass until a test-owned funding seam exists.
 */
export const FUNDING = '[BLOCKED: test-owned funding seam]';

/** Exactly 24,000 UTF-16 units, all non-BMP. */
export const LONG_PREMISE = '\u{1F30A}'.repeat(12_000);

export const modelCalls = (modelLog: string) =>
  readFileSync(modelLog, 'utf8').split('\n').filter(Boolean).length;

export const newStoryPath = (scripted: boolean) =>
  scripted ? '/stories/new?scripted=true' : '/stories/new';

export const premiseBox = (page: Page) =>
  page.getByRole('textbox', { name: 'What is your story about?' });
/** The start control: Begin for a written prompt, Play for a prepared experience. */
export const startButton = (page: Page) =>
  page.getByRole('button', { name: /^(Begin|Play)$/ });
/** The explicit Open the start status offers once the story is playable. */
export const openLink = (page: Page) =>
  page.getByRole('link', { name: 'Open', exact: true });

/** The maximum a start may draw is shown beside its control once the server has reported it. */
export async function showCost(page: Page): Promise<void> {
  await expect(page.getByText(/^Up to \$/)).toBeVisible();
}

export async function writePrompt(
  page: Page,
  prompt = 'A lighthouse keeper hears a second bell.',
  scripted = true,
): Promise<void> {
  await page.goto(newStoryPath(scripted));
  await premiseBox(page).fill(prompt);
  await showCost(page);
}

export async function choosePrepared(
  page: Page,
  scripted = true,
): Promise<void> {
  await page.goto(newStoryPath(scripted));
  await page.getByRole('radio', { name: /The Bell Beneath the Tide/ }).check();
  await showCost(page);
}

/** Starts the story the form describes and waits for the playable story's passage 1. */
export async function startAndOpen(page: Page): Promise<void> {
  await startButton(page).click();
  await page.waitForURL(/\/stories\/starts\//);
  await openLink(page).click();
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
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
