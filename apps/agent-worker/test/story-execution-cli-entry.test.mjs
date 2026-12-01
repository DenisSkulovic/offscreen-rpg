// D06 E1 D6-AC-H01 H05: the real launcher run as the Node ENTRY module, in a bounded subprocess under the pinned Node
// version, must get through the real composition.mjs back-import (composition imports the launcher for its cleanup
// helpers) without an ESM top-level-await deadlock. The git answers are the only thing replaced (see the preload);
// the artifact closure, lockfile, pins and every module import are real. The run stops at the first credential read
// (a URL file that does not exist), so there is no database, migration, lease, Temporal or network effect.
// Needs the installed and built workspace, like the rest of this package's integration-shaped checks.
import process from 'node:process';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  computeArtifactIdentity,
  makeBuildReceipt,
  receiptPath,
} from './story-execution-fixture/artifact-identity.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const LAUNCHER = path.join(HERE, 'story-execution-qualification.mjs');
const PRELOAD = new URL(
  './story-execution-fixture/test-git-preload.mjs',
  import.meta.url,
).href;
const FAKE_SHA = 'e'.repeat(40);
const RUN = '44444444-4444-4444-8444-444444444444';

function manifest(root, home) {
  const pg = {
    systemIdentifier: '7123456789012345678',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRole: 'mig_role',
    migrationRoleOid: 16402,
    runtimeRole: 'run_role',
    runtimeRoleOid: 16403,
    migrationUrlFile: path.join(root, 'absent-mig.url'),
    runtimeUrlFile: path.join(root, 'absent-run.url'),
  };
  return {
    schema: 'story-execution-qualification.v1',
    sourceSha: FAKE_SHA,
    runId: RUN,
    suite: 'sql',
    postgres: pg,
    temporal: null,
    authorization: {
      exclusiveDb: true,
      installSchemaAndGrants: true,
      nativeNamespaceAndOwnedRuns: false,
    },
    leasePath: path.join(
      home,
      '.offscreen',
      'qualification',
      'db-claims',
      `${pg.systemIdentifier}-${pg.databaseOid}`,
    ),
    journalPath: path.join(
      ROOT,
      '.offscreen',
      'qualification',
      RUN,
      'journal.jsonl',
    ),
  };
}

test('direct entry reaches and completes the real composition back-import (no top-level-await deadlock)', (t) => {
  const pinned = fs
    .readFileSync(path.join(ROOT, '.node-version'), 'utf8')
    .trim();
  assert.equal(
    process.versions.node,
    pinned,
    'run under the pinned Node version',
  );

  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-entry-')),
  );
  const home = path.join(root, 'home');
  fs.mkdirSync(home, { mode: 0o700 });
  const manifestFile = path.join(root, 'manifest.json');
  fs.writeFileSync(manifestFile, JSON.stringify(manifest(root, home)), {
    mode: 0o600,
  });

  // a real closure receipt for the pretend candidate, computed from the real built workspace
  const identity = computeArtifactIdentity({
    checkout: ROOT,
    sourceSha: FAKE_SHA,
  });
  const receipt = receiptPath(ROOT, FAKE_SHA);
  fs.mkdirSync(path.dirname(receipt), { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    receipt,
    `${JSON.stringify(makeBuildReceipt({ identity, command: ['probe'] }))}\n`,
    { mode: 0o600 },
  );
  t.after(() => fs.rmSync(receipt, { force: true }));

  const r = spawnSync(
    process.execPath,
    [
      '--import',
      PRELOAD,
      LAUNCHER,
      '--suite',
      'sql',
      '--authorize-disposable',
      '--source-sha',
      FAKE_SHA,
      '--run-id',
      RUN,
      '--manifest',
      manifestFile,
    ],
    {
      encoding: 'utf8',
      timeout: 90_000,
      killSignal: 'SIGKILL',
      env: { PATH: process.env.PATH, HOME: home, SE_FAKE_HEAD: FAKE_SHA },
    },
  );
  assert.equal(r.signal, null, `subprocess was killed (hung?): ${r.stderr}`);
  assert.notEqual(
    r.status,
    13,
    'Node exit 13 = unsettled top-level await (the H05 deadlock)',
  );
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  // got through: source gate, fixed suite import, preload of composition/faults/db, THEN the credential capture refused
  assert.match(r.stderr, /CustodyRefusal:url-file-unreadable/);
  assert.deepEqual(fs.readdirSync(home), [], 'no lease or other effect');
  assert.equal(
    fs.existsSync(path.join(ROOT, '.offscreen', 'qualification', RUN)),
    false,
    'no journal',
  );
});
