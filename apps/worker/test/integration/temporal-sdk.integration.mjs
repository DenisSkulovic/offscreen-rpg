// What the host relies on in the installed Temporal SDK and no type states.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

test('WRK-13: the installed SDK reports an Activity it could not start with the message the host counts', () => {
  const source = readFileSync(
    createRequire(import.meta.url).resolve('@temporalio/worker/lib/worker.js'),
    'utf8',
  );
  assert.ok(source.includes('Error while processing ActivityTask.start'));
});
