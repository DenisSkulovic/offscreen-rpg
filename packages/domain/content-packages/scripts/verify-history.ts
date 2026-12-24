// Checks that content/starter/releases.json keeps every identity and digest recorded at a
// baseline commit. Build the package first. Usage:
//   pnpm --filter @offscreen/content-packages verify:history <baseline commit or ref>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inventoryHistoryProblems } from '../dist/src/starter-release/history.rules.js';

const inventoryPath = 'content/starter/releases.json';
const git = (...args: string[]) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const [baseline] = process.argv.slice(2);
if (baseline === undefined || baseline === '' || baseline.startsWith('-')) {
  console.error('Usage: verify:history <baseline commit or ref>');
  process.exit(2);
}

try {
  const commit = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${baseline}^{commit}`,
  ).trim();
  const root = git('rev-parse', '--show-toplevel').trim();
  const earlier: unknown = JSON.parse(
    git('show', `${commit}:${inventoryPath}`),
  );
  const current: unknown = JSON.parse(
    readFileSync(join(root, inventoryPath), 'utf8'),
  );
  const problems = inventoryHistoryProblems(earlier, current);
  if (problems.length > 0) {
    console.error(
      `Starter inventory history broken against ${commit}:\n  ${problems.join('\n  ')}`,
    );
    process.exit(1);
  }
  console.log(`Starter inventory keeps every entry recorded at ${commit}.`);
} catch (error) {
  console.error(
    `Starter inventory history check failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
