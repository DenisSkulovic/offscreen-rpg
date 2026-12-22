// The command as a process, and the report file it writes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openReportFile } from './report.mjs';

test('the started command lists the catalog and exits 0', () => {
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const { status, stdout } = spawnSync(process.execPath, [cli, 'list'], {
    encoding: 'utf8',
  });
  assert.equal(status, 0);
  assert.match(stdout, /verification catalog/);
});

test('a report is written atomically in a directory of its own', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'verify-report-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { path, write } = openReportFile(root);
  assert.ok(path.startsWith(join(root, '.offscreen/verification/run-')));
  write('first');
  write('second');
  assert.equal(readFileSync(path, 'utf8'), 'second');
  assert.deepEqual(readdirSync(dirname(path)), ['report.json']);
});
