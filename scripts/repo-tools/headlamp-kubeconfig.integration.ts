import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { writeKubeconfigFile } from './headlamp-kubeconfig.ts';

test('the file is written privately, creating its directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'headlamp-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const target = join(dir, 'sub', 'config');
  writeKubeconfigFile(target, 'x\n', '/repo');
  expect(readFileSync(target, 'utf8')).toBe('x\n');
  expect(statSync(target).mode & 0o777).toBe(0o600);
});
