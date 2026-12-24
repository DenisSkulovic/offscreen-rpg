// What a failed end-to-end case shows of the servers' logs, read from real files.
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL } from 'node:url';

test('a failed case carries what each server logged since it began, and nothing older', async () => {
  const { readServerLogs } = await import(
    new URL('server-logs.ts', import.meta.url).href
  );
  const dir = mkdtempSync(join(tmpdir(), 'e2e-logs-'));
  try {
    writeFileSync(join(dir, 'api.log'), 'before é\n');
    const since = readServerLogs(dir);
    appendFileSync(join(dir, 'api.log'), 'during é\n');
    writeFileSync(join(dir, 'worker.log'), 'started later\n');
    assert.deepEqual(since(), [
      { name: 'api.log', text: 'during é\n' },
      { name: 'worker.log', text: 'started later\n' },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
