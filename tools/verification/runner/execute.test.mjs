import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  executeChecks,
  runCommand,
} from '@offscreen/infra-verification/diagnostic-engine';
import {
  buildVerificationCatalog,
  buildVerificationPlan,
  REPO_ROOT,
} from './catalog.mjs';
import { runChildCommand, runVerification } from './execute.mjs';
import { acquireLiveResource, executeSectionWithCleanup } from './section.mjs';
import {
  appendCleanupEntry,
  appendScenarioRow,
  createVerificationReport,
  finalizeReport,
  reportContainsForbiddenSecrets,
  SECRET_SENTINEL,
} from './report.mjs';

const tempRoot = () => mkdtempSync(join(tmpdir(), 'verify-exec-'));

/** The one active generic subject: infra source profile with injected scenario execution. */
function infraSourcePlan() {
  const built = buildVerificationPlan({
    subject: buildVerificationCatalog(REPO_ROOT).infra,
    profile: 'source',
    live: false,
  });
  assert.equal(built.ok, true);
  return built.plan;
}

const section = {
  id: 'fixture-live',
  tier: 'LIVE',
  resources: ['redis:single'],
  scenarioIds: ['FIXTURE-01'],
};

test('without --live a resource section never acquires and reports NOT-RUN', async () => {
  let acquires = 0;
  const result = await executeSectionWithCleanup(section, {
    live: false,
    adapters: {
      redis: {
        acquire: async () => {
          acquires += 1;
          return {
            publicFacts: {},
            privateHandle: {},
            release: async () => {
              void 0;
            },
          };
        },
      },
    },
  });
  assert.equal(acquires, 0);
  assert.equal(result.engine.status, 'NOT-RUN');
  assert.deepEqual(result.cleanup, []);
  assert.ok(result.scenarios.every((row) => row.status === 'NOT-RUN'));
});

test('with an injected handle the resource is released even when the scenario fails', async () => {
  let released = 0;
  const adapters = {
    redis: {
      acquire: async () => ({
        publicFacts: { profile: 'single' },
        privateHandle: {},
        release: async () => {
          released += 1;
        },
      }),
    },
  };
  const result = await executeSectionWithCleanup(section, {
    live: true,
    adapters,
    runScenario: async () => ({
      status: 'FAIL',
      reason: 'busted',
      durationMs: 1,
    }),
  });
  assert.equal(released, 1);
  assert.equal(result.engine.status, 'FAIL');
  assert.deepEqual(result.cleanup, [
    { resource: 'redis:single', status: 'PASS', reason: null },
  ]);
});

test('a throwing release is a cleanup FAIL and drives report exit code 1', async () => {
  const adapters = {
    redis: {
      acquire: async () => ({
        publicFacts: {},
        privateHandle: {},
        release: async () => {
          throw new Error('cleanup exploded');
        },
      }),
    },
  };
  const result = await executeSectionWithCleanup(section, {
    live: true,
    adapters,
    runScenario: async () => ({ status: 'PASS', durationMs: 1 }),
  });
  assert.equal(result.cleanup[0].status, 'FAIL');

  const repoRoot = tempRoot();
  const { report } = createVerificationReport({
    repoRoot,
    subject: { kind: 'infra', id: 'infra' },
    profile: 'source',
    live: true,
    revision: null,
    dirty: null,
    selectedSections: [section.id],
  });
  for (const scenario of result.scenarios)
    appendScenarioRow(report, scenario, repoRoot);
  for (const entry of result.cleanup) appendCleanupEntry(report, entry);
  finalizeReport(report, { interrupted: false });
  assert.ok(report.scenarios.every((row) => row.status === 'PASS'));
  assert.equal(report.exitCode, 1);
});

test('a missing adapter is NOT-RUN rather than success', async () => {
  const result = await executeSectionWithCleanup(section, {
    live: true,
    adapters: {},
  });
  assert.equal(result.engine.status, 'NOT-RUN');
  assert.ok(result.scenarios.every((row) => row.status === 'NOT-RUN'));
});

test('a failed predecessor blocks its dependent and an independent sibling still runs', async () => {
  const ran = [];
  const check = (id, requires, status) => ({
    id,
    tier: 'SOURCE',
    requires,
    async run() {
      ran.push(id);
      return { status };
    },
  });
  const rows = await executeChecks([
    check('source', [], 'FAIL'),
    check('dependent', ['source'], 'PASS'),
    check('sibling', [], 'PASS'),
  ]);
  assert.deepEqual(ran, ['source', 'sibling']);
  assert.deepEqual(
    rows.map((row) => [row.id, row.status]),
    [
      ['source', 'FAIL'],
      ['dependent', 'BLOCKED'],
      ['sibling', 'PASS'],
    ],
  );
});

test('runChildCommand maps timeout to public TIMEOUT', async () => {
  const outcome = await runChildCommand(
    process.execPath,
    ['-e', 'setTimeout(() => { void 0; }, 5000)'],
    { cwd: tempRoot(), timeoutMs: 50, run: runCommand },
  );
  assert.equal(outcome.status, 'TIMEOUT');
  assert.equal(outcome.reasonCode, 'timeout');
});

test('every manifest scenario id of the infra source section is emitted', async () => {
  const plan = infraSourcePlan();
  const expected = [...plan.sections.flatMap((row) => row.scenarioIds)].sort();
  assert.ok(expected.length > 0);
  const result = await runVerification(plan, {
    repoRoot: tempRoot(),
    progress: () => {
      void 0;
    },
    runScenario: async () => ({ status: 'PASS', durationMs: 1 }),
  });
  assert.deepEqual(
    result.report.scenarios.map((row) => row.scenarioId).sort(),
    expected,
  );
});

test('an interrupted run leaves later scenarios NOT-RUN and the report incomplete', async () => {
  const result = await runVerification(infraSourcePlan(), {
    repoRoot: tempRoot(),
    progress: () => {
      void 0;
    },
    runScenario: async ({ runContext }) => {
      runContext.interrupted = true;
      return { status: 'PASS', durationMs: 1 };
    },
  });
  assert.equal(result.report.complete, false);
  assert.equal(result.report.scenarios[0].status, 'PASS');
  assert.ok(
    result.report.scenarios.slice(1).every((row) => row.status === 'NOT-RUN'),
  );
  assert.notEqual(result.exitCode, 0);
});

test('malformed child results are sanitized and secrets excluded', async () => {
  const result = await runVerification(infraSourcePlan(), {
    repoRoot: tempRoot(),
    progress: () => {
      void 0;
    },
    runScenario: async () => ({
      status: 'WEIRD',
      reason: SECRET_SENTINEL,
      detail: 'raw stderr should not survive',
      durationMs: 5,
      childReportPath: 'https://evil.example/report.json',
    }),
  });
  assert.equal(result.report.scenarios[0].status, 'FAIL');
  assert.equal(reportContainsForbiddenSecrets(result.report), false);
  assert.ok(!JSON.stringify(result.report).includes('SUPERSECRET'));
});

test('acquireLiveResource refuses non-live context', async () => {
  await assert.rejects(
    async () =>
      acquireLiveResource(
        { kind: 'redis', profile: 'single' },
        { live: false },
        {},
      ),
    /without --live/,
  );
});
