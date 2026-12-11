// Discriminator 2: stale executor. A worker is frozen (SIGSTOP: alive, not dead), Temporal's heartbeat timeout
// hands the mission to a replacement worker, then the frozen worker is resumed (SIGCONT). Required outcome:
// after the replacement takes ownership, the stale executor performs no provider send, write or publication.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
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
const obs = (name, v) => console.log(`OBS ${name}: ${JSON.stringify(v)}`);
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
    mkdtempSync(join(tmpdir(), 'offscreen-stale-')),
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

function worker(queue, extra = {}) {
  const p = spawn(
    process.execPath,
    [join(ROOT, 'd1/worker.mjs'), env.address, queue, bundlePath],
    {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        MASTRA_TELEMETRY_DISABLED: '1',
        ...extra,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  p.lines = [];
  for (const s of [p.stdout, p.stderr])
    s.on('data', (d) => {
      // drain both pipes; optionally echo
      const l = String(d).split('\n').filter(Boolean);
      p.lines.push(...l);
      if (process.env.DEBUG_WORKERS)
        for (const x of l) console.log(`[${p.pid}] ${x.slice(0, 200)}`);
    });
  p.waitFor = (text, ms = 30_000) =>
    new Promise((res, rej) => {
      const t0 = Date.now(),
        tick = setInterval(() => {
          const hit = p.lines.find((l) => l.includes(text));
          if (hit) {
            clearInterval(tick);
            res(hit);
          } else if (Date.now() - t0 > ms) {
            clearInterval(tick);
            rej(new Error(`timeout waiting for ${text}`));
          }
        }, 50);
    });
  return p;
}
const stopped = async (pid) => {
  for (let i = 0; i < 300; i++) {
    if (readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0] === 'T')
      return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('not stopped');
};
function snapshot(dir, stalePid) {
  const app = new DatabaseSync(join(dir, 'app.db')),
    prov = new DatabaseSync(join(dir, 'provider.db'));
  const dump = (q) => JSON.stringify(app.prepare(q).all());
  return {
    staleCharges: prov
      .prepare('SELECT COUNT(*) n FROM charges WHERE pid = ?')
      .get(stalePid).n,
    charges: prov.prepare('SELECT COUNT(*) n FROM charges').get().n,
    state: [
      'SELECT * FROM workbench ORDER BY path',
      'SELECT shelf, path, rev FROM library ORDER BY shelf, path, rev',
      'SELECT * FROM publications',
      'SELECT id, status FROM missions',
      'SELECT * FROM permits ORDER BY seq',
      'SELECT mission, seq FROM observations ORDER BY seq',
      'SELECT key, state FROM effects ORDER BY key',
    ]
      .map(dump)
      .join('|'),
  };
}

async function scenario(side, replacementEnv) {
  const dir = mkdtempSync(join(tmpdir(), 'offscreen-stale-run-')),
    queue = `q-${side}-${Math.random().toString(36).slice(2)}`;
  const stale = worker(queue, {
    CRASH_AT: 'after-record@8',
    CRASH_MODE: 'stop',
  }); // freezes inside the child
  await stale.waitFor('worker-ready');
  const handle = await env.client.workflow.start('missionWorkflow', {
    taskQueue: queue,
    workflowId: `w-${queue}`,
    args: [{ side, dir, mission: 'm1' }],
  });
  await stopped(stale.pid);
  const atFreeze = snapshot(dir, stale.pid);
  const replacement = worker(queue, replacementEnv);
  await replacement.waitFor('worker-ready');
  return { dir, stale, replacement, handle, atFreeze };
}

for (const side of SIDES) {
  test(`${side} S1 stale worker resumes after the replacement finished`, async () => {
    const { dir, stale, replacement, handle, atFreeze } = await scenario(
      side,
      {},
    );
    const result = await handle.result();
    const afterReplacement = snapshot(dir, stale.pid);
    process.kill(stale.pid, 'SIGCONT');
    const staleResult = await stale
      .waitFor('activity-finished')
      .catch((e) => e.message);
    const afterStale = snapshot(dir, stale.pid);
    for (const p of [stale, replacement]) p.kill('SIGTERM');
    obs(`${side}-s1`, {
      workflow: result.status,
      attempts: result.attempts,
      staleResult,
      staleChargesAtFreeze: atFreeze.staleCharges,
      staleChargesAfter: afterStale.staleCharges,
      stateChangedByStale: afterStale.state !== afterReplacement.state,
      charges: afterStale.charges,
    });
    assert.equal(result.status, 'published');
    assert.equal(
      afterStale.staleCharges,
      atFreeze.staleCharges,
      'stale executor sent nothing after losing ownership',
    );
    assert.equal(
      afterStale.state,
      afterReplacement.state,
      'stale executor changed nothing after losing ownership',
    );
  });

  test(`${side} S2 stale worker resumes while the replacement is mid-run`, async () => {
    const { dir, stale, replacement, handle, atFreeze } = await scenario(side, {
      SLOW_AT: 'after-record@12',
    });
    await replacement.waitFor('slow-start');
    process.kill(stale.pid, 'SIGCONT');
    const staleResult = await stale
      .waitFor('activity-finished')
      .catch((e) => e.message);
    const result = await handle.result();
    const end = snapshot(dir, stale.pid);
    const app = new DatabaseSync(join(dir, 'app.db'));
    const publications = app
      .prepare('SELECT COUNT(*) n FROM publications')
      .get().n;
    for (const p of [stale, replacement]) p.kill('SIGTERM');
    obs(`${side}-s2`, {
      workflow: result.status,
      staleResult,
      staleChargesAtFreeze: atFreeze.staleCharges,
      staleChargesEnd: end.staleCharges,
      charges: end.charges,
      publications,
    });
    assert.equal(
      end.staleCharges,
      atFreeze.staleCharges,
      'stale executor sent nothing after losing ownership',
    );
    assert.ok(
      !/"status":"published"/.test(staleResult),
      'stale executor did not publish',
    );
    assert.equal(result.status, 'published');
    assert.equal(publications, 1);
    assert.equal(end.charges, TOTAL);
  });
}
