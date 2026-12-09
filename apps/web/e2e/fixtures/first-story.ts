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
export const beginButton = (page: Page) =>
  page.getByRole('button', { name: 'Begin', exact: true });

export async function showCost(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Show the cost' }).click();
  await expect(page.getByRole('region', { name: 'Cost' })).toBeVisible();
}

export async function quoteCustom(
  page: Page,
  premise = 'A lighthouse keeper hears a second bell.',
  scripted: boolean,
): Promise<void> {
  await page.goto(newStoryPath(scripted));
  await premiseBox(page).fill(premise);
  await showCost(page);
}

export async function quotePrepared(
  page: Page,
  scripted: boolean,
): Promise<void> {
  await page.goto(newStoryPath(scripted));
  await page.getByRole('radio', { name: /The Bell Beneath the Tide/ }).check();
  await showCost(page);
}

/** Records every PUT of a launch the page sends. */
export function launchPuts(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PUT' &&
      request.url().includes('/api/stories/launches/')
    ) {
      urls.push(request.url());
    }
  });
  return urls;
}