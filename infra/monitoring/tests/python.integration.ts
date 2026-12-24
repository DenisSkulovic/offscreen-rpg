// Runs the monitor's own Python suite, so that it fails with the other infrastructure tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

import { test } from 'vitest';

// The suite waits for real deadlines and takes about 30 seconds.
const SUITE_MS = 180_000;

test(
  'the Python suite of the monitor passes',
  () => {
    const { status, stderr } = spawnSync(
      'python3',
      ['-B', '-m', 'unittest', 'discover', '--start-directory', '.'],
      { cwd: import.meta.dirname, encoding: 'utf8', timeout: SUITE_MS },
    );
    assert.equal(status, 0, stderr);
    // Python 3.12 exits with 5 when it finds no test; an older one does not.
    assert.match(stderr, /^Ran [1-9]\d* tests/m);
  },
  SUITE_MS,
);
