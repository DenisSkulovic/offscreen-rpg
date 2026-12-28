// Specification test of docs/system/engineering-environment.md, "What CI runs": the last row that
// names a file says which suites a pull request with a change of it starts, and the jobs are listed. Turbo reports what
// each suite reads (a dry run executes nothing); a change of any of those files changes the suite's hash.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { changesCi, jobsFor, SUITES } from './ci-scope.ts';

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

const lines = readFileSync(REQUIREMENT, 'utf8')
  .split(/^### /mu)
  .filter((section) => section.startsWith('What CI runs\n'))
  .flatMap((section) => section.split('\n'));

const rows = lines.flatMap((line) => {
  const cells = /^\| (.+?) +\| (`.+`) +\| (.+?) +\| (.+?) +\|$/u.exec(line);
  const [, change = '', files = '', integration = '', other = ''] = cells ?? [];
  const globs = Array.from(files.matchAll(/`([^`]+)`/gu), ([, glob]) => glob);
  return cells ? [{ change, globs, integration, other }] : [];
});

const directories = new Map(
  suites.map(({ taskId, directory }) => [directory, toUnit(taskId)]),
);

/** Node's globs pass over names that begin with a dot; here they are names like any other. */
const withoutDots = (name: string) => name.replace(/(^|[/{,])\.(?=\w)/gu, '$1');

/** The last row that names the file, among the first `count` rows. */
function findRow(file: string, count = rows.length): number {
  return rows
    .slice(0, count)
    .findLastIndex(({ globs }) =>
      globs.some((glob = '') =>
        path.matchesGlob(withoutDots(file), withoutDots(glob)),
      ),
    );
}

/** The suites a row names for the file, with "its own" and "as its unit" worked out. */
function namedBy(index: number, file: string): ReturnType<typeof startedBy> {
  const row = rows[index];
  assert.ok(row, `${file} has a row`);
  const other = toNames(
    row.other.replace(/^as its unit(?:, )?/u, '') || 'none',
    [...OTHER_SUITES.values()].sort(),
  );
  if (row.integration === 'its own') {
    const own = [...directories].find(([directory]) =>
      file.startsWith(`${directory}/`),
    );
    return { integration: own ? [own[1]] : [], other };
  }
  if (row.integration === 'as its unit') {
    const unit = namedBy(findRow(file, index), file);
    return { ...unit, other: [...new Set([...unit.other, ...other])].sort() };
  }
  return { integration: toNames(row.integration, units), other };
}

const files = execFileSync('git', ['ls-files', '-z'], {
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
})
  .split('\0')
  .filter(Boolean);
const rowOf = new Map(files.map((file) => [file, findRow(file)]));

const toWords = ({ integration, other }: ReturnType<typeof startedBy>) =>
  `${integration.join(', ') || 'none'} | ${other.join(', ') || 'none'}`;

/** What is wrong, one line for each file, in full: the reader has to change the row or the inputs. */
const expectNone = (lines: readonly string[]) => {
  assert.equal(lines.join('\n'), '');
};

test('every file has a row', () => {
  expectNone(files.filter((file) => rowOf.get(file) === -1));
});

test('every row is the last one for some file', () => {
  const used = new Set(rowOf.values());
  expectNone(
    rows.flatMap(({ change }, index) => (used.has(index) ? [] : change)),
  );
});

test.each(rows.map(({ change }, index) => ({ change, index })))(
  'a change of $change starts exactly the suites of its row',
  ({ index }) => {
    expectNone(
      files
        .filter((file) => rowOf.get(file) === index)
        .flatMap((file) => {
          const [starts, named] = [startedBy(file), namedBy(index, file)].map(
            toWords,
          );
          return starts === named
            ? []
            : `${file} starts ${String(starts)}, not ${String(named)}`;
        }),
    );
  },
);

const workflowSchema = z.object({
  name: z.string(),
  on: z.unknown(),
  jobs: z.record(
    z.string(),
    z.object({
      name: z.string().optional(),
      if: z.string().optional(),
      needs: z.union([z.string(), z.array(z.string())]).optional(),
      'timeout-minutes': z.number().optional(),
      outputs: z.record(z.string(), z.string()).optional(),
    }),
  ),
});
const WORKFLOWS = '.github/workflows';
const workflows = readdirSync(WORKFLOWS).map((file) =>
  workflowSchema.parse(parse(readFileSync(path.join(WORKFLOWS, file), 'utf8'))),
);
const jobs = workflows.flatMap(({ jobs: own }) =>
  Object.entries(own).map(([id, job]) => ({ ...job, name: job.name ?? id })),
);

/** The condition under which a job runs that has something to do for the output of the scope job. */
const conditionOf = (output: string, value: unknown) =>
  `\${{ needs.scope.outputs.${output} ${Array.isArray(value) ? "!= '[]'" : "== 'true'"} }}`;

/** The conditions that a suite alone fulfils. */
const conditionsFor = (taskId: string) =>
  Object.entries(jobsFor([taskId]))
    .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value))
    .map(([output, value]) => conditionOf(output, value));

const LAST = 'Everything needed has passed';
const ON_RED_MAIN =
  "${{ github.event.workflow_run.event == 'push' && github.event.workflow_run.conclusion != 'success' }}";
const CONDITIONS = new Map([
  [undefined, 'always'],
  ['${{ always() }}', 'always'],
  [ON_RED_MAIN, 'when `main` is red'],
]);
const whenItRuns = (condition: string | undefined) =>
  CONDITIONS.get(condition) ?? 'when reached';

test('the jobs are the listed ones, and each runs and stops when its row says', () => {
  const listed = lines.flatMap(
    (line) =>
      /^\| `(.+?)` +\| (always|when reached|when `main` is red) +\| .+ \| (\d+ minutes) +\|$/u
        .exec(line)
        ?.slice(1)
        .join(', ') ?? [],
  );
  assert.deepEqual(
    jobs
      .map(({ name, if: when, 'timeout-minutes': limit }) =>
        [name, whenItRuns(when), `${String(limit)} minutes`].join(', '),
      )
      .sort(),
    listed.sort(),
  );
});

test('every suite has exactly one job, which runs when the suite is reached', () => {
  expectNone(
    suites.flatMap(({ taskId }) => {
      const conditions = conditionsFor(taskId);
      const own = jobs.filter(({ if: when }) =>
        conditions.includes(when ?? ''),
      );
      return own.length === 1 ? [] : `${taskId}: ${String(own.length)} jobs`;
    }),
  );
});

test('a job that runs only when reached waits for a suite, and hears of it', () => {
  const conditions = new Set(
    suites.flatMap(({ taskId }) => conditionsFor(taskId)),
  );
  expectNone(
    jobs.flatMap(({ name, if: when }) =>
      whenItRuns(when) !== 'when reached' || conditions.has(when ?? '')
        ? []
        : `${name}: ${String(when)}`,
    ),
  );
  const outputs = Object.keys(jobsFor([])).map((output) => [
    output,
    `\${{ steps.scope.outputs.${output} }}`,
  ]);
  assert.deepEqual(
    jobs.flatMap(({ outputs: own }) => (own ? [own] : [])),
    [Object.fromEntries(outputs)],
  );
});

test('the last job waits for every other one of its workflow', () => {
  const [workflow] = workflows.filter(({ jobs: own }) =>
    Object.values(own).some(({ name }) => name === LAST),
  );
  const own = Object.entries(workflow?.jobs ?? {});
  const last = own.find(([, { name }]) => name === LAST)?.[1];
  assert.equal(last?.if, '${{ always() }}');
  assert.deepEqual(
    last.needs,
    own.filter(([, { name }]) => name !== LAST).map(([id]) => id),
  );
});

test('every workflow starts on a pull request, on a push to main and by hand, and one after them', () => {
  const [last, ...others] = workflows.toSorted(
    (a, b) => Number('red' in b.jobs) - Number('red' in a.jobs),
  );
  for (const workflow of others) {
    assert.deepEqual(workflow.on, {
      push: { branches: ['main'] },
      pull_request: null,
      workflow_dispatch: null,
    });
  }
  assert.deepEqual(last?.on, {
    workflow_run: {
      workflows: others.map(({ name }) => name),
      types: ['completed'],
      branches: ['main'],
    },
  });
});
