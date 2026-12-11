// D1 outcome tests: real local Temporal dev server (the repository's pinned CLI, loopback, no UI), worker
// processes killed with SIGKILL mid-activity, a replacement worker, and evidence from both databases.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode } from '@temporalio/worker';
import { PARENT_SENDS, CHILD_SENDS } from '../shared/fixture.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = process.env.TEMPORAL_CLI,
  CLI_SHA256 =
    '960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a';
const TOTAL = PARENT_SENDS + CHILD_SENDS;
const SIDES = (process.env.SIDES ?? 'b,a-tool,a-native').split(',');
let env, bundlePath;

before(async () => {
  assert.equal(
    createHash('sha256').update(readFileSync(CLI)).digest('hex'),
    CLI_SHA256,
    'pinned Temporal CLI',
  );
  env = await TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: CLI },
      ip: '127.0.0.1',
      ui: false,
      log: { format: 'pretty', level: 'warn' },
    },
  });
  bundlePath = join(
    mkdtempSync(join(tmpdir(), 'offscreen-d1-')),
    'workflows.js',
  );
  writeFileSync(
    bundlePath,
    (
      await bundleWorkflowCode({
        workflowsPath: join(ROOT, 'd1/workflows.mjs'),
        logger: {
          trace() {},
          debug() {},
          info() {},
          warn() {},
          error: console.error,
          log() {},
        },
      })
    ).code,
  );
});
after(() => env?.teardown());

function worker(queue, crashAt) {
  const p = spawn(
    process.execPath,
    [join(ROOT, 'd1/worker.mjs'), env.address, queue, bundlePath],
    {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        MASTRA_TELEMETRY_DISABLED: '1',
        ...(crashAt ? { CRASH_AT: crashAt } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  p.ready = new Promise((res) =>
    p.stdout.on('data', (d) => String(d).includes('worker-ready') && res()),
  );
  p.exited = once(p, 'exit');
  return p;
}
function evidence(dir) {
  const app = new DatabaseSync(join(dir, 'app.db')),
    prov = new DatabaseSync(join(dir, 'provider.db'));
  return {
    charges: prov.prepare('SELECT COUNT(*) n FROM charges').get().n,
    publications: app.prepare('SELECT COUNT(*) n FROM publications').get().n,
  };
}

async function scenario(side, crashAt) {
  const dir = mkdtempSync(join(tmpdir(), 'offscreen-d1-run-')),
    queue = `q-${side}-${Math.random().toString(36).slice(2)}`;
  const first = worker(queue, crashAt);
  await first.ready;
  const handle = await env.client.workflow.start('missionWorkflow', {
    taskQueue: queue,
    workflowId: `w-${queue}`,
    args: [{ side, dir, mission: 'm1' }],
  });
  let second;
  if (crashAt) {
    const [code, signal] = await first.exited;
    assert.equal(
      signal,
      'SIGKILL',
      `worker should die at ${crashAt} (code ${code})`,
    );
    second = worker(queue);
    await second.ready; // replacement worker; Temporal does the rest
  }
  const result = await handle.result();
  for (const p of [first, second]) p?.kill('SIGTERM');
  return { result, ...evidence(dir) };
}

for (const side of SIDES) {
  test(`${side} D1 happy: one Activity runs the whole mission`, async () => {
    const r = await scenario(side);
    assert.deepEqual(
      [r.result.status, r.charges, r.publications],
      ['published', TOTAL, 1],
    );
  });
  test(`${side} D1 R1: worker killed after a recorded send inside the child; new worker resumes from the journal`, async () => {
    const r = await scenario(side, 'after-record@8');
    assert.deepEqual(
      [r.result.status, r.result.attempts, r.charges, r.publications],
      ['published', ['activity-lost', 'published'], TOTAL, 1],
    );
  });
  test(`${side} D1 R3: worker killed after provider acceptance; workflow holds, no resend`, async () => {
    const r = await scenario(side, 'after-provider@13');
    assert.deepEqual(
      [r.result.status, r.charges, r.publications],
      ['held', 13, 0],
    );
  });
  test(`${side} D1 R3: worker killed after publication commit; workflow reports published once`, async () => {
    const r = await scenario(side, 'after-publish-commit@m1');
    assert.deepEqual(
      [r.result.status, r.charges, r.publications],
      ['published', TOTAL, 1],
    );
  });
}
