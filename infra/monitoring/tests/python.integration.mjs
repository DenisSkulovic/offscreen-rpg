// Runs the monitor's own Python suite, so that it fails with the other infrastructure tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('the Python suite of the monitor passes', () => {
  const { status, stderr } = spawnSync(
    'python3',
    ['-B', '-m', 'unittest', 'discover', '--start-directory', '.'],
    {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      timeout: 180_000,
    },
  );
  assert.equal(status, 0, stderr);
  // Python 3.12 exits with 5 when it finds no test; an older one does not.
  assert.match(stderr, /^Ran [1-9]\d* tests/m);
});
