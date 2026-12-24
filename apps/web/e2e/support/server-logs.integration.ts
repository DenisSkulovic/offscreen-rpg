// What a failed end-to-end case shows of the servers' logs, read from real files.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { readServerLogs } from './server-logs';

test('a failed case carries what each server logged since it began, and nothing older', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-logs-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  writeFileSync(join(dir, 'api.log'), 'before é\n');
  const since = readServerLogs(dir);
  appendFileSync(join(dir, 'api.log'), 'during é\n');
  writeFileSync(join(dir, 'worker.log'), 'started later\n');
  expect(since()).toEqual([
    { name: 'api.log', text: 'during é\n' },
    { name: 'worker.log', text: 'started later\n' },
  ]);
});
