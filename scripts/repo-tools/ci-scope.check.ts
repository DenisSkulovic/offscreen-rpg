// Specification test of docs/system/engineering-environment.md, "What CI runs": each row of its
// table names a change and the suites that a pull request with that change starts. Turbo reports what
// each suite reads (a dry run executes nothing); a change of any of those files changes the suite's hash.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { changesCi, SUITES } from './ci-scope.ts';

const REQUIREMENT = 'docs/system/engineering-environment.md';
const OTHER_SUITES = new Map([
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
const { globalCacheInputs, tasks } = dryRunSchema.parse(
  JSON.parse(
    execFileSync(
      'pnpm',
      ['-s', 'exec', 'turbo', 'run', ...SUITES, '--dry=json'],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    ),
  ),
);
const suites = tasks.filter(
  ({ task, command }) => SUITES.includes(task) && command !== '<NONEXISTENT>',
);

/** The files whose change changes the hash of each task: its own, and those of the builds it needs. */
const readBy = new Map<string, ReadonlySet<string>>();
function filesOf(taskId: string): ReadonlySet<string> {
  const known = readBy.get(taskId);
  if (known) {
    return known;
  }
  const task = tasks.find((candidate) => candidate.taskId === taskId);
  assert.ok(task, `${taskId} is in the dry run`);
  const files = new Set([
    ...Object.keys(globalCacheInputs.files),
    ...Object.keys(task.inputs).map((file) => path.join(task.directory, file)),
    ...task.dependencies.flatMap((id) => [...filesOf(id)]),
  ]);
  readBy.set(taskId, files);
  return files;
}

/** The suites a change of the file starts, in the words of the table. */
function startedBy(file: string) {
  const started = suites
    .filter(({ taskId }) => changesCi(file) || filesOf(taskId).has(file))
    .map(({ taskId }) => taskId);
  return {
    integration: started
      .filter((id) => !OTHER_SUITES.has(id))
      .map(toUnit)
      .sort(),
    other: started.flatMap((id) => OTHER_SUITES.get(id) ?? []).sort(),
  };
}

function toUnit(taskId: string): string {
  return taskId.replace(/^@offscreen\/(.+)#test:integration$/u, '$1');
}

const units = suites
  .map(({ taskId }) => taskId)
  .filter((id) => !OTHER_SUITES.has(id))
  .map(toUnit)
  .sort();

/** `none`, `all`, `all but a, b` or `a, b`. */
function toNames(cell: string, all: readonly string[]): string[] {
  if (cell === 'none') {
    return [];
  }
  const names = cell.replace(/^all(?: but )?/u, '').split(', ');
  return cell.startsWith('all')
    ? all.filter((name) => !names.includes(name))
    : names;
}

const rows = readFileSync(REQUIREMENT, 'utf8')
  .split(/^### /mu)
  .filter((section) => section.startsWith('What CI runs\n'))
  .flatMap((section) => section.split('\n'))
  .flatMap((line) => {
    const cells =
      /^\| (.+?) +\| (?:`|\[)([^`\]]+)\S+ *\| (.+?) +\| (.+?) +\|$/u.exec(line);
    const [, change = '', file = '', integration = '', other = ''] =
      cells ?? [];
    return cells ? [{ change, file, integration, other }] : [];
  });

test('the table is read, and names files that exist', () => {
  expect(rows.length).toBeGreaterThan(20);
  expect(rows.filter(({ file }) => !existsSync(file))).toEqual([]);
});

test.each(rows)(
  'a change of $change starts exactly the suites of its row',
  ({ file, integration, other }) => {
    expect(startedBy(file)).toEqual({
      integration: toNames(integration, units),
      other: toNames(other, [...OTHER_SUITES.values()].sort()),
    });
  },
);
