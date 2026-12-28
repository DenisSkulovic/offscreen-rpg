// Specification test of docs/system/engineering-environment.md, "What CI runs": the last row that
// names a file says which suites a pull request with a change of it starts, and the jobs are listed. Turbo reports what
// each suite reads (a dry run executes nothing); a change of any of those files changes the suite's hash.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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

const OTHERS = [...OTHER_SUITES.values()].sort();

/** `none`, `all`, `all but a, b` or `a, b`; a name that is none of `all` is refused. */
function toNames(cell: string, all: readonly string[]): string[] {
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
const [changeTable = [], jobTable = []] = readFileSync(REQUIREMENT, 'utf8')
  .split(/^### /mu)
  .filter((section) => section.startsWith('What CI runs\n'))
  .flatMap((section) => section.split(/\n(?!\|)/u))
  .filter((block) => block.startsWith('\n|') || block.includes('\n|'))
  .map((block) =>
    block
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .slice(2),
  );

/** The cells of a row; one with another number of cells is refused. */
function toCells(line: string, count: number): string[] {
  const cells = line
    .split(/(?<!\\)\|/u)
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.equal(cells.length, count, `cells in ${line}`);
  return cells;
}

/** The parts of a cell that stand in backticks; where `only`, nothing else may stand there. */
function toCode(cell: string, only: boolean): string[] {
  if (only) {
    assert.match(cell, /^`[^`]+`(?:, `[^`]+`)*$/u);
  }
  return Array.from(cell.matchAll(/`([^`]+)`/gu), ([, code = '']) => code);
}

const rows = changeTable.map((line) => {
  const [change = '', globs = '', integration = '', other = ''] = toCells(
    line,
    4,
  );
  return { change, globs: toCode(globs, true), integration, other };
});

const directories = new Map(
  suites.map(({ taskId, directory }) => [directory, toUnit(taskId)]),
);

/** Node's globs pass over names that begin with a dot; here they are names like any other. */
const withoutDots = (name: string) => name.replace(/(^|[/{,])\.(?=\w)/gu, '$1');
const matches = (file: string, glob: string) =>
  path.matchesGlob(withoutDots(file), withoutDots(glob));

/** The last row that names the file, among the first `count` rows. */
function findRow(file: string, count = rows.length): number {
  return rows
    .slice(0, count)
    .findLastIndex(({ globs }) => globs.some((glob) => matches(file, glob)));
}

const OF_ITS_UNIT = 'as its unit';

/** The integration tests a cell names for the file; `ofUnit` are those of its unit's row. */
function toUnits(cell: string, file: string, ofUnit: string[]): string[] {
  switch (cell) {
    case OF_ITS_UNIT:
      return ofUnit;
    case 'its own':
      return [...directories]
        .filter(([directory]) => file.startsWith(`${directory}/`))
        .map(([, unit]) => unit);
    default:
      return toNames(cell, units);
  }
}

/** The suites a row names for the file, with "its own" and "as its unit" worked out. */
function namedBy(index: number, file: string): ReturnType<typeof startedBy> {
  const row = rows[index];
  assert.ok(row, `${file} has a row`);
  const [first = '', ...more] = row.other.split(', ');
  const unit = [row.integration, first].includes(OF_ITS_UNIT)
    ? namedBy(findRow(file, index), file)
    : { integration: [], other: [] };
  return {
    integration: toUnits(row.integration, file, unit.integration),
    other:
      first === OF_ITS_UNIT
        ? [
            ...new Set([
              ...unit.other,
              ...toNames(more.join(', ') || 'none', OTHERS),
            ]),
          ].sort()
        : toNames(row.other, OTHERS).sort(),
  };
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

test('every row is the last one for some file, and each of its patterns names one', () => {
  const used = new Set(rowOf.values());
  assert.ok(rows.length > 0);
  expectNone(
    rows.flatMap(({ change, globs }, index) => [
      ...(used.has(index) ? [] : [change]),
      ...globs.filter((glob) => !files.some((file) => matches(file, glob))),
    ]),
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
  on: z.unknown(),
  jobs: z.record(
    z.string(),
    z.object({
      name: z.string().optional(),
      if: z.string().optional(),
      needs: z.union([z.string(), z.array(z.string())]).optional(),
      outputs: z.record(z.string(), z.string()).optional(),
      strategy: z
        .object({ matrix: z.record(z.string(), z.unknown()) })
        .optional(),
      steps: z.array(z.object({ run: z.string().optional() })),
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
type Job = (typeof jobs)[number];

/** What a job looks like that runs when the scope job names something for it in this output. */
const whenReached = (output: string, value: unknown) => ({
  needs: 'scope',
  if: `\${{ needs.scope.outputs.${output} ${Array.isArray(value) ? "!= '[]'" : "== 'true'"} }}`,
  matrix: Array.isArray(value)
    ? `\${{ fromJSON(needs.scope.outputs.${output}) }}`
    : undefined,
});
const conditionOf = (job: Job) => ({
  needs: job.needs,
  if: job.if,
  matrix: Object.values(job.strategy?.matrix ?? {})[0],
});

/** The jobs that a suite alone starts. */
const jobsOf = (taskId: string) =>
  Object.entries(jobsFor([taskId]))
    .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value))
    .flatMap(([output, value]) =>
      jobs.filter((job) =>
        isDeepStrictEqual(conditionOf(job), whenReached(output, value)),
      ),
    );

const toSuite = (taskId: string) => OTHER_SUITES.get(taskId) ?? toUnit(taskId);
const suitesOf = (job: Job) =>
  suites
    .filter(({ taskId }) => jobsOf(taskId).includes(job))
    .map(({ taskId }) => toSuite(taskId))
    .sort();

const listed = jobTable.map((line) => {
  const [name = '', runs = '', names = '', commands = ''] = toCells(line, 4);
  return { name: toCode(name, true).join(), runs, names, commands };
});

test('every suite has exactly one job, which runs when the suite is reached', () => {
  expectNone(
    suites.flatMap(({ taskId }) => {
      const { length } = jobsOf(taskId);
      return length === 1 ? [] : `${taskId}: ${String(length)} jobs`;
    }),
  );
});

test('the jobs are the listed ones', () => {
  assert.deepEqual(
    jobs.map(({ name }) => name).sort(),
    listed.map(({ name }) => name).sort(),
  );
});

test.each(listed)('$name runs when its row says, what its row says', (row) => {
  const job = jobs.find(({ name }) => name === row.name);
  assert.ok(job);
  if (row.runs === 'always') {
    assert.deepEqual(conditionOf(job), {
      needs: undefined,
      if: undefined,
      matrix: undefined,
    });
  } else {
    assert.equal(row.runs, 'when reached');
  }
  const all = [...units, ...OTHERS];
  assert.deepEqual(
    suitesOf(job),
    row.names.startsWith('every unit but ')
      ? toNames(row.names.replace('every unit', 'all'), units)
      : toNames(row.names, all).sort(),
  );
  const run = job.steps.flatMap((step) => step.run?.trim() ?? []);
  expectNone(
    toCode(row.commands, false).filter(
      (command) => command !== 'ci-scope.ts' && !run.includes(command),
    ),
  );
});

test('the scope job compares a pull request, starts all else, and says all it found', () => {
  const scope = jobs.find(({ outputs }) => outputs !== undefined);
  assert.deepEqual(
    scope?.outputs,
    Object.fromEntries(
      Object.keys(jobsFor([])).map((output) => [
        output,
        `\${{ steps.scope.outputs.${output} }}`,
      ]),
    ),
  );
  assert.equal(
    scope.steps.at(-1)?.run,
    `node scripts/repo-tools/ci-scope.ts \${{ github.event_name != 'pull_request' && '--all' || '' }} | tee -a "$GITHUB_OUTPUT"`,
  );
});

test('every workflow starts on a pull request, on a push to main and by hand', () => {
  for (const workflow of workflows) {
    assert.deepEqual(workflow.on, {
      push: { branches: ['main'] },
      pull_request: null,
      workflow_dispatch: null,
    });
  }
});
