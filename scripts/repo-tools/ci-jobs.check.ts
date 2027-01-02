// Specification test of docs/system/engineering-environment.md, "What CI runs": the workflows hold
// exactly the listed jobs, each with the condition, the suites and the commands of its row.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { jobsFor } from '@offscreen/ci-scope/rules';
import {
  OTHER_SUITES,
  suites,
  toUnit,
  units,
  OTHERS,
  toNames,
  jobTable,
} from './ci-table.ts';
import { expectNone, toCells, toCode } from './requirement-table.ts';

const workflowSchema = z.object({
  name: z.string(),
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
      steps: z.array(
        z.object({
          run: z.string().optional(),
          uses: z.string().optional(),
          with: z.record(z.string(), z.unknown()).default({}),
        }),
      ),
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
/** A matrix that the workflow itself lists only shares out a suite, so it is no condition. */
const conditionOf = (job: Job) => {
  const [matrix] = Object.values(job.strategy?.matrix ?? {});
  return {
    needs: job.needs,
    if: job.if,
    matrix: Array.isArray(matrix) ? undefined : matrix,
  };
};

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

const ANSWER = workflows.find(({ jobs: own }) => 'passed' in own)?.jobs ?? {};

/** What a job looks like that no suite starts. */
const CONDITIONS: Record<string, object | undefined> = {
  always: { needs: undefined, if: undefined },
  'once a day': { needs: undefined, if: undefined },
  'after all others': {
    needs: Object.keys(ANSWER).filter((id) => id !== 'passed'),
    if: '${{ always() }}',
  },
  // A fork's pull request can come from a branch called main, so only pushes count.
  'when `main` is red': {
    needs: undefined,
    if: "${{ github.event.workflow_run.event == 'push' && github.event.workflow_run.conclusion != 'success' }}",
  },
};

/** The answer is given by an expression that is too long for the table. */
const runs = (text: string, command: string) =>
  command === 'jq --exit-status'
    ? text ===
      `jq --exit-status 'map_values(.result) | debug | all(.[]; . == "success" or . == "skipped")' <<< "$RESULTS"`
    : text === command || text.startsWith(`${command} \${{ github.event_name `);

test('every suite has exactly one job, which runs when the suite is reached', () => {
  expectNone(
    suites.flatMap(({ taskId }) => {
      const { length } = jobsOf(taskId);
      return length === 1 ? [] : `${taskId}: ${String(length)} jobs`;
    }),
  );
});

test('each infrastructure test runs in exactly one part: one leaves out a folder, the other all else', () => {
  const shared = jobs.filter(({ strategy }) =>
    Array.isArray(Object.values(strategy?.matrix ?? {})[0]),
  );
  assert.deepEqual(
    shared.map(({ strategy }) => strategy?.matrix),
    [
      {
        include: [
          { part: 'local development', without: 'infra/!(development)/**' },
          { part: 'all else', without: 'infra/development/**' },
        ],
      },
    ],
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
  const condition = CONDITIONS[row.runs];
  if (condition) {
    assert.deepEqual(conditionOf(job), { matrix: undefined, ...condition });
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
      (command) =>
        !command.startsWith('pnpm install ') &&
        !run.some((text) => runs(text, command)),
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
    `node tools/ci-scope/src/cli.ts \${{ github.event_name != 'pull_request' && '--all' || '' }} | tee -a "$GITHUB_OUTPUT"`,
  );
});

test('the job that decides installs only what it runs, without the store of all packages', () => {
  const scope = jobs.find(({ outputs }) => outputs !== undefined);
  assert.deepEqual(
    scope?.steps.find(({ uses }) => uses === './.github/actions/setup')?.with,
    {
      filter: '@offscreen/ci-scope',
      'only-dependencies': 'true',
      'task-cache': 'false',
    },
  );
  const setup = readFileSync('.github/actions/setup/action.yml', 'utf8');
  assert.ok(
    setup.includes(
      "cache: ${{ inputs.only-dependencies != 'true' && 'pnpm' || '' }}",
    ),
  );
  assert.ok(
    setup.includes(
      `run: pnpm install --frozen-lockfile \${{ inputs.only-dependencies == 'true' && '--prod' || '' }} \${{ inputs.filter && format('--filter "{0}"', inputs.filter) || '' }}\n`,
    ),
  );
});

test('every workflow starts on a pull request, on a push to main and by hand; one follows them, one is daily', () => {
  const others = workflows.filter(
    ({ name }) => !['Red main', 'Advisories'].includes(name),
  );
  assert.deepEqual(workflows.find(({ name }) => name === 'Advisories')?.on, {
    schedule: [{ cron: '17 5 * * *' }],
    workflow_dispatch: null,
  });
  for (const workflow of others) {
    assert.deepEqual(workflow.on, {
      push: { branches: ['main'] },
      pull_request: null,
      workflow_dispatch: null,
    });
  }
  assert.deepEqual(workflows.find(({ name }) => name === 'Red main')?.on, {
    workflow_run: {
      workflows: others.map(({ name }) => name),
      types: ['completed'],
      branches: ['main'],
    },
  });
});
