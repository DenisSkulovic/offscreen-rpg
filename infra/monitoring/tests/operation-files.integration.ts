import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onTestFinished, test } from 'vitest';

import { OperationEventWriter } from '../operation-event.ts';

test('REC-57 each record is a private file of its own in the folder of the monitor', () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'offscreen-monitor-'));
  onTestFinished(() => {
    rmSync(stateRoot, { recursive: true });
  });
  const writer = new OperationEventWriter({ stateRoot, disabled: false });
  writer.begin('safe.op')?.finish('success');
  assert.equal(writer.diagnostic, '');
  const files = readdirSync(stateRoot);
  assert.equal(files.length, 2);
  for (const file of files) {
    assert.match(file, /^events-op-[0-9a-f-]{36}\.jsonl$/);
    assert.equal(statSync(join(stateRoot, file)).mode & 0o777, 0o600);
  }
});
