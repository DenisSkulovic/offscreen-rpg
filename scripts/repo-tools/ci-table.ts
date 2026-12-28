// The section "What CI runs" of docs/system/engineering-environment.md as data, beside the suites that
// Turbo knows. ci-scope.check.ts compares every file with them, and ci-jobs.check.ts every job.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { z } from 'zod';
import { SUITES } from '@offscreen/ci-scope/rules';
import { readTables } from './requirement-table.ts';

export const OTHER_SUITES = new Map([
  ['@offscreen/web#test:e2e', 'application'],
  ['//#test:integration:infra', 'infrastructure'],
  ['//#test:e2e:root', 'local Admin'],
  ['//#test:integration:tools', 'repository tools'],
]);

const dryRunSchema = z.object({
  globalCacheInputs: z.object({ files: z.record(z.string(), z.string()) }),
  tasks: z.array(
    z.object({
      taskId: z.string(),
      task: z.string(),
      command: z.string(),
      directory: z.string(),
      inputs: z.record(z.string(), z.string()),
      dependencies: z.array(z.string()),
    }),
  ),
});
export const { globalCacheInputs, tasks } = dryRunSchema.parse(
  JSON.parse(
    execFileSync(
      'pnpm',
      ['-s', 'exec', 'turbo', 'run', ...SUITES, '--dry=json'],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    ),
  ),
);
export const suites = tasks.filter(
  ({ task, command }) => SUITES.includes(task) && command !== '<NONEXISTENT>',
);

export function toUnit(taskId: string): string {
  return taskId.replace(/^@offscreen\/(.+)#test:integration$/u, '$1');
}

export const units = suites
  .map(({ taskId }) => taskId)
  .filter((id) => !OTHER_SUITES.has(id))
  .map(toUnit)
  .sort();

export const OTHERS = [...OTHER_SUITES.values()].sort();

/** `none`, `all`, `all but a, b` or `a, b`; a name that is none of `all` is refused. */
export function toNames(cell: string, all: readonly string[]): string[] {
  if (cell === 'none') {
    return [];
  }
  const isAll = /^all(?: but |$)/u.test(cell);
  const names = cell
    .replace(/^all(?: but |$)/u, '')
    .split(', ')
    .filter(Boolean);
  assert.deepEqual(
    names.filter((name) => !all.includes(name)),
    [],
    `names in "${cell}"`,
  );
  return isAll ? all.filter((name) => !names.includes(name)) : names;
}

/** The two tables of the section, without their heads. */
export const [changeTable = [], jobTable = []] = readTables('What CI runs');
