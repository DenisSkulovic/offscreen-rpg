import { appendFileSync, readFileSync } from 'node:fs';
import { recordsCoverage, removeBrowserSourceMaps } from './support/coverage';
import { running } from './support/state';
import { REPO_ROOT } from './support/workspace';

/** Made after the application ended, because its processes write their records then. */
async function reportCoverage(): Promise<void> {
  const { describeCoverage, writeCoverageReport } =
    await import('./support/coverage-report');
  const summary = describeCoverage(await writeCoverageReport(REPO_ROOT));
  console.log(
    `\n${summary}\nEvery file, line by line: coverage/e2e/index.html`,
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }
}

export default async function globalTeardown(): Promise<void> {
  const stack = running.stack;
  if (!stack) {
    return;
  }
  const refused = readFileSync(stack.egressLog, 'utf8');
  try {
    await stack.stop();
  } finally {
    running.services?.stop();
    delete running.stack;
  }
  if (refused !== '') {
    throw new Error(
      `non-loopback connection from a stack process:\n${refused}`,
    );
  }
  if (recordsCoverage) {
    try {
      await reportCoverage();
    } finally {
      removeBrowserSourceMaps();
    }
  }
}
