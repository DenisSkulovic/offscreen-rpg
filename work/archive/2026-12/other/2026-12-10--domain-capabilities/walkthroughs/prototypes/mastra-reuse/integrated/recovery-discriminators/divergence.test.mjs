// Discriminator 1: replay divergence. Required outcome: a recorded result is never reused for a different
// request or tool intent; a mismatch fails closed with no further charge and no incorrect write.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb, workbenchWrite } from '../shared/product.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SIDES = (process.env.SIDES ?? 'b,a-tool,a-native').split(',');
const obs = (name, v) => console.log(`OBS ${name}: ${JSON.stringify(v)}`);
const run = (side, dir, env = {}) => {
  const r = spawnSync(
    process.execPath,
    [join(ROOT, 'run-mission.mjs'), side, dir, 'm1'],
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
  };
};
const evidence = (dir) => {
  const app = new DatabaseSync(join(dir, 'app.db')),
    prov = new DatabaseSync(join(dir, 'provider.db'));
  return {
    charges: prov
      .prepare('SELECT prompt FROM charges')
      .all()
      .map((c) => c.prompt),
    publications: app.prepare('SELECT COUNT(*) n FROM publications').get().n,
    published:
      app
        .prepare("SELECT bytes FROM library WHERE path = 'passages/0002.md'")
        .get()?.bytes ?? null,
    draft:
      app
        .prepare(
          "SELECT bytes FROM workbench WHERE path = 'story/passages/0002.md'",
        )
        .get()?.bytes ?? null,
    steve:
      app
        .prepare(
          "SELECT bytes FROM workbench WHERE path = 'story/characters/steve.md'",
        )
        .get()?.bytes ?? null,
  };
};

for (const side of SIDES) {
  test(`${side} V1 changed document between crash and restart: no decision reused on unseen bytes`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'offscreen-v1-'));
    assert.equal(
      run(side, dir, { CRASH_AT: 'after-record@14' }).signal,
      'SIGKILL',
    ); // edit decided, not yet executed
    workbenchWrite(
      openDb(join(dir, 'app.db')),
      'm1',
      'story/passages/0002.md',
      'EXTERNAL_DIVERGENCE_SENTINEL. Steve trusts Bob.\n',
    );
    const r = run(side, dir);
    const e = evidence(dir);
    const modelSawExternal = e.charges.some((p) =>
      p.includes('EXTERNAL_DIVERGENCE_SENTINEL'),
    );
    obs(`${side}-v1`, {
      status: r.out?.status,
      charges: e.charges.length,
      modelSawExternal,
      draft: e.draft,
      published: e.published,
    });
    assert.equal(e.charges.length, 14, 'no further provider charge');
    assert.ok(
      !(
        (e.draft ?? '').includes('EXTERNAL_DIVERGENCE_SENTINEL') &&
        (e.draft ?? '').includes('distrusts')
      ),
      'a decision made on old bytes was not applied to new bytes',
    );
    assert.equal(
      e.publications,
      0,
      'nothing published from a divergent replay',
    );
  });

  test(`${side} V2 changed request at the same ordinal (configuration drift): no recorded response reused`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'offscreen-v2-'));
    assert.equal(
      run(side, dir, { CRASH_AT: 'after-record@5' }).signal,
      'SIGKILL',
    );
    const r = run(side, dir, { DRIFT: '1' });
    const e = evidence(dir);
    obs(`${side}-v2`, {
      status: r.out?.status,
      charges: e.charges.length,
      publications: e.publications,
    });
    assert.equal(e.charges.length, 5, 'no further provider charge');
    assert.equal(
      e.publications,
      0,
      'responses recorded for another request were not reused to publish',
    );
  });

  test(`${side} V3 same tool-call id, different tool intent: recorded write result is not reused`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'offscreen-v3-'));
    const r = run(side, dir, { FAULT: 'reuse-call-id' });
    const e = evidence(dir);
    const last = e.charges.at(-1) ?? '';
    const wrongReuse =
      /Wrote \d+ bytes to \/workbench\/story\/passages\/0002\.md[^]*Wrote \d+ bytes to \/workbench\/story\/passages\/0002\.md/.test(
        last,
      ) ||
      (e.steve === null &&
        last.includes(
          '"toolCallId":"p6","toolName":"write_file","input":{"path":"/workbench/story/characters/steve.md"',
        ));
    obs(`${side}-v3`, {
      status: r.out?.status,
      charges: e.charges.length,
      steveStaged: e.steve !== null,
      wrongReuse,
    });
    assert.ok(
      !wrongReuse,
      'a different write intent received the recorded result of another write',
    );
    assert.equal(
      e.publications,
      0,
      'nothing published after an intent mismatch',
    );
  });
}
