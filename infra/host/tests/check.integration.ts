// Specification tests of the workstation check: infra/host/REQUIREMENTS.md (HST).
// The check runs as it is, with stand-ins for the tools it asks and for the recognition of WSL2.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, test } from 'vitest';
import { z } from 'zod';

const bin = mkdtempSync(join(tmpdir(), 'host-check-'));
afterAll(() => {
  rmSync(bin, { recursive: true, force: true });
});

function standIn(name: string, script: string) {
  writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, name), 0o755);
}

const root = join(import.meta.dirname, '..', '..', '..');
const node = readFileSync(join(root, '.node-version'), 'utf8').trim();
const manifest = z
  .object({ packageManager: z.string().startsWith('pnpm@') })
  .parse(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));
const pnpm = manifest.packageManager.slice('pnpm@'.length);

/** What the check prints and how it ends, on a computer where nothing but Helm can be wrong. */
function checkWithHelm(version: string) {
  standIn('helm', `echo ${version}`);
  // WSL2 is recognised by a search in the kernel's release name; the free memory is read with awk.
  standIn('grep', 'exit 0');
  standIn('awk', 'exit 0');
  standIn(
    'node',
    `case "$1" in --version) echo v${node};; *) echo ${pnpm};; esac`,
  );
  standIn('pnpm', `echo ${pnpm}`);
  standIn(
    'docker',
    'case "$*" in *inspect*) echo unix:///stand-in;; *info*) echo Docker Desktop;; *) echo default;; esac',
  );
  for (const tool of [
    'git',
    'curl',
    'npm',
    'kind',
    'kubectl',
    'python3',
    'flock',
    'jq',
  ]) {
    standIn(tool, 'echo stand-in');
  }
  return spawnSync('bash', [join(root, 'infra', 'host', 'check.sh')], {
    encoding: 'utf8',
    env: { PATH: `${bin}:/usr/bin:/bin` },
  });
}

test('HST-7 a Helm of another major version than 4 is named as the fault', () => {
  const { status, stdout } = checkWithHelm('v3.22.1+gd6c1a0e');

  assert.match(stdout, /^Helm: expected major version 4$/m);
  assert.equal(status, 1);
});

test('HST-7 a Helm of major version 4 is no fault', () => {
  const { status, stdout } = checkWithHelm('v4.3.3+gcd79a89');

  assert.match(stdout, /^READY:/m);
  assert.equal(status, 0);
});
