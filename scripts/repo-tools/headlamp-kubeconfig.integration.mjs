import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeKubeconfigFile } from './headlamp-kubeconfig.mjs';

test('the file is written privately, creating its directory', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'headlamp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'sub', 'config');
  writeKubeconfigFile(target, 'x\n', '/repo');
  assert.equal(readFileSync(target, 'utf8'), 'x\n');
  assert.equal(statSync(target).mode & 0o777, 0o600);
});
