// Records what the application executes during the tests, only with `E2E_COVERAGE=1`
// (`pnpm test:e2e:coverage`): Node writes a process's record when it ends, Chromium's is taken from
// every page. `coverage-report.ts` makes the report of both.
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { globSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './workspace';

export const recordsCoverage = process.env.E2E_COVERAGE === '1';

const RECORDS = join(REPO_ROOT, 'coverage/e2e-raw');

/** For the environment of an application process. */
export function serverCoverageEnv(): Record<string, string> {
  return recordsCoverage ? { NODE_V8_COVERAGE: join(RECORDS, 'server') } : {};
}

export function clearCoverage(): void {
  rmSync(RECORDS, { recursive: true, force: true });
  mkdirSync(join(RECORDS, 'browser'), { recursive: true });
}

/** Leaves the Web build as an ordinary one would, which has no source maps for browser code. */
export function removeBrowserSourceMaps(): void {
  const files = join(REPO_ROOT, 'apps/web/.next/static');
  for (const map of globSync('**/*.map', { cwd: files })) {
    rmSync(join(files, map));
  }
}

/** Starts recording a page; the returned function ends it and keeps what the browser executed. */
export async function recordPage(page: Page): Promise<() => Promise<void>> {
  if (!recordsCoverage) {
    return () => Promise.resolve();
  }
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  return async () => {
    const entries = await page.coverage.stopJSCoverage();
    writeFileSync(
      join(RECORDS, 'browser', `${randomUUID()}.json`),
      JSON.stringify(entries),
    );
  };
}
