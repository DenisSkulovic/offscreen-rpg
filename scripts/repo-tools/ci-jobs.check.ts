// Specification test of docs/system/engineering-environment.md, "What CI runs": the workflows hold
// exactly the listed jobs, each with the condition, the suites and the commands of its row.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { jobsFor } from './ci-scope.ts';
import {
  OTHER_SUITES,
  suites,
  toUnit,
  units,
  OTHERS,
  toNames,
  jobTable,
  toCells,
  toCode,
  expectNone,
} from './ci-table.ts';

const workflowSchema = z.object({
  on: z.unknown(),
  jobs: z.record(
    z.string(),
    z.object({
      name: z.string().optional(),
      if: z.string().optional(),
      'timeout-minutes': z.number().optional(),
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
  const [name = '', runs = '', limit = '', names = '', commands = ''] = toCells(
    line,
    5,
  );
  return { name: toCode(name, true).join(), runs, limit, names, commands };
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
  assert.equal(`${String(job['timeout-minutes'])} minutes`, row.limit);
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
