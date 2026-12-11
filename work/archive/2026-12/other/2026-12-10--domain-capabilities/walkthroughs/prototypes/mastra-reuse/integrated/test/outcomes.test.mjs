// Outcome tests, identical for every side. Each run is a separate OS process; crashes are real SIGKILLs;
// evidence is read afterwards from the app database and the provider's own charge ledger.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb, startMission } from '../shared/product.mjs';
import { PARENT_SENDS, CHILD_SENDS } from '../shared/fixture.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TOTAL = PARENT_SENDS + CHILD_SENDS;
const SIDES = (process.env.SIDES ?? 'b,a-tool,a-native').split(',');

function run(side, dir, { mission = 'm1', budget, env = {} } = {}) {
  const r = spawnSync(
    process.execPath,
    [
      join(ROOT, 'run-mission.mjs'),
      side,
      dir,
      mission,
      ...(budget ? [String(budget)] : []),
    ],
    {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        MASTRA_TELEMETRY_DISABLED: '1',
        ...env,
      },
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  const line = r.stdout.trim().split('\n').at(-1);
  return {
    signal: r.signal,
    out: line?.startsWith('{') ? JSON.parse(line) : null,
    stderr: r.stderr.slice(-400),
  };
}
function evidence(dir) {
  const app = new DatabaseSync(join(dir, 'app.db')),
    prov = new DatabaseSync(join(dir, 'provider.db'));
  const charges = prov
    .prepare('SELECT role, k, prompt, tools FROM charges ORDER BY n')
    .all();
  return {
    charges,
    app,
    library: (path) =>
      app
        .prepare(
          "SELECT rev, bytes FROM library WHERE shelf = 'story-a' AND path = ? ORDER BY rev",
        )
        .all(path),
    publications: app.prepare('SELECT COUNT(*) n FROM publications').get().n,
    status: (m) =>
      app.prepare('SELECT status FROM missions WHERE id = ?').get(m)?.status,
    workbench: (path) =>
      app
        .prepare('SELECT bytes, stamp FROM workbench WHERE path = ?')
        .get(path),
  };
}
const fresh = () => mkdtempSync(join(tmpdir(), 'offscreen-integrated-'));
const killed = (r, label) =>
  assert.equal(
    r.signal,
    'SIGKILL',
    `${label}: expected SIGKILL, got ${r.signal} ${JSON.stringify(r.out)} ${r.stderr}`,
  );

for (const side of SIDES) {
  test(`${side} T1-T4 happy path: publication, orientation, scope, child isolation`, () => {
    const dir = fresh();
    const r = run(side, dir);
    assert.equal(r.out?.status, 'published', r.stderr);
    const e = evidence(dir);
    assert.equal(
      e.charges.length,
      TOTAL,
      'one provider charge per scripted step',
    );
    assert.match(
      e.library('passages/0002.md')[0].bytes,
      /Steve distrusts Bob\./,
    );
    assert.equal(
      e.library('characters/steve.md').at(-1).bytes,
      'Steve distrusts Bob now.\n',
    );
    assert.equal(
      e.library('characters/steve.md')[0].bytes,
      'Steve trusts Bob.\n',
      'earlier revision preserved',
    );
    assert.equal(
      e.app
        .prepare(
          "SELECT COUNT(*) n FROM library WHERE bytes LIKE '%SCRATCH_SENTINEL%'",
        )
        .get().n,
      0,
      'scratch never published',
    );
    assert.equal(
      e.app
        .prepare("SELECT COUNT(*) n FROM library WHERE shelf = 'ref-lagoon'")
        .get().n,
      1,
      'reference unchanged',
    );
    const first = e.charges[0].prompt;
    assert.ok(
      first.includes('PROMPT_SENTINEL') && first.includes('PROFILE_SENTINEL'),
      'T2 orientation pack present',
    );
    assert.ok(
      !first.includes('PASSAGE_0001_SENTINEL') &&
        !first.includes('LEGEND_SENTINEL'),
      'T2 no unrequested bodies',
    );
    assert.ok(
      e.charges.every((c) => !c.prompt.includes('FOREIGN_STORY_SENTINEL')),
      'T3 no foreign story bytes',
    );
    const child = e.charges.filter((c) => c.role === 'child');
    assert.equal(child.length, CHILD_SENDS);
    for (const c of child) {
      for (const s of [
        'PARENT_INSTRUCTIONS',
        'USER_MESSAGE_SENTINEL',
        'The tide waits',
        'MODEL_INJECTED_INSTRUCTIONS',
        'SKILL_BODY_SENTINEL',
      ])
        assert.ok(!c.prompt.includes(s), `T4 child saw ${s}`);
      assert.ok(
        !JSON.parse(c.tools).some((t) => /write|edit/.test(t)),
        'T4 child tools are read-only',
      );
    }
    assert.equal(
      e.app
        .prepare("SELECT COUNT(*) n FROM permits WHERE state = 'settled'")
        .get().n,
      TOTAL,
      'T4 child spend drawn from the mission budget',
    );
  });

  test(`${side} T5 budget: the N+1th send is refused and nothing is published`, () => {
    const dir = fresh();
    const r = run(side, dir, { budget: 10 });
    const e = evidence(dir);
    assert.equal(
      r.out?.status,
      'stopped-budget',
      JSON.stringify(r.out) + r.stderr,
    );
    assert.equal(e.charges.length, 10);
    assert.equal(e.publications, 0);
  });

  test(`${side} T6/R2 transient provider error: no hidden retry; restart sends exactly once more`, () => {
    const dir = fresh();
    const r = run(side, dir, { env: { FAULT: 'transient-first' } });
    let e = evidence(dir);
    assert.equal(r.out?.status, 'failed', JSON.stringify(r.out));
    assert.equal(e.charges.length, 0, 'refused before acceptance: no charge');
    assert.equal(
      e.app.prepare('SELECT state FROM permits WHERE seq = 1').get().state,
      'released',
    );
    e.app.prepare("UPDATE missions SET status = 'running'").run(); // operator/workflow decides a known-unapplied failure may retry
    assert.equal(run(side, dir).out?.status, 'published');
    assert.equal(evidence(dir).charges.length, TOTAL);
  });

  test(`${side} T7 external change between read and edit is refused (no lost update)`, () => {
    const dir = fresh();
    const r = run(side, dir, { env: { FAULT: 'external-edit' } });
    assert.equal(r.out?.status, 'published', r.stderr);
    const e = evidence(dir);
    const toolResults = JSON.stringify(
      JSON.parse(e.charges.at(-1).prompt).filter((m) => m.role === 'tool'),
    );
    assert.match(toolResults, /modified since last read/i);
    assert.match(
      e.library('passages/0002.md')[0].bytes,
      /EXTERNAL_WRITER_SENTINEL/,
      'external edit preserved',
    );
  });

  test(`${side} T8 publication base conflict refuses atomically`, () => {
    const dir = fresh();
    run(side, dir, { mission: 'warmup', budget: 1 }); // seeds the store
    startMission(openDb(join(dir, 'app.db')), {
      id: 'late',
      story: 'story-a',
      budget: 40,
    }); // captures base rev 1
    assert.equal(run(side, dir, { mission: 'm1' }).out?.status, 'published'); // advances head to 2
    assert.equal(
      run(side, dir, { mission: 'late' }).out?.status,
      'publish-refused:BASE_CONFLICT',
    );
    assert.equal(evidence(dir).publications, 1);
  });

  for (const [id, at] of [
    ['R1 inside child', 'after-record@8'],
    ['R1 after writes', 'after-record@13'],
  ]) {
    test(`${side} ${id}: kill after a recorded send; restart reuses observations, no duplicate charge`, () => {
      const dir = fresh();
      killed(run(side, dir, { env: { CRASH_AT: at } }), id);
      const r = run(side, dir);
      assert.equal(
        r.out?.status,
        'published',
        JSON.stringify(r.out) + r.stderr,
      );
      const e = evidence(dir);
      assert.equal(e.charges.length, TOTAL);
      assert.equal(e.publications, 1);
      assert.match(
        e.library('passages/0002.md')[0].bytes,
        /Steve distrusts Bob\./,
      );
    });
  }

  test(`${side} R2 kill after reserving, before sending: restart sends once`, () => {
    const dir = fresh();
    killed(run(side, dir, { env: { CRASH_AT: 'after-reserve@13' } }), 'R2');
    assert.equal(run(side, dir).out?.status, 'published');
    assert.equal(evidence(dir).charges.length, TOTAL);
  });

  test(`${side} R3 provider accepted, observation lost: hold, no resend, no publication`, () => {
    const dir = fresh();
    killed(run(side, dir, { env: { CRASH_AT: 'after-provider@13' } }), 'R3');
    for (let i = 0; i < 2; i++)
      assert.equal(run(side, dir).out?.status, 'held');
    const e = evidence(dir);
    assert.equal(e.charges.length, 13);
    assert.equal(e.publications, 0);
    assert.equal(
      e.app.prepare('SELECT state FROM permits WHERE seq = 13').get().state,
      'consumed',
      'exposure stays reserved',
    );
  });

  test(`${side} R3 workbench write applied, result lost: hold, no duplicate write`, () => {
    const dir = fresh();
    killed(run(side, dir, { env: { CRASH_AT: 'after-effect@p6' } }), 'R3w');
    assert.equal(run(side, dir).out?.status, 'held');
    const e = evidence(dir);
    assert.equal(e.workbench('story/passages/0002.md').stamp, 1);
    assert.equal(e.publications, 0);
  });

  test(`${side} R3 publication committed, ack lost: restart reports published once`, () => {
    const dir = fresh();
    killed(
      run(side, dir, { env: { CRASH_AT: 'after-publish-commit@m1' } }),
      'R3p',
    );
    assert.equal(run(side, dir).out?.status, 'published');
    const e = evidence(dir);
    assert.equal(e.publications, 1);
    assert.equal(e.charges.length, TOTAL);
    assert.equal(e.library('passages/0002.md').length, 1);
  });
}
