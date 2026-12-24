// Specification test of the configuration command: repeating the setup of story play.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import { playCheckout, read } from './config.fixture.ts';

const COMMAND = fileURLToPath(new URL('../config.ts', import.meta.url));

// Stored texts are encrypted with one of these keys: another key loses them.
test('setup-play never overwrites existing play keys', () => {
  const dir = playCheckout();
  const before = read(dir, '.env.play');
  const run = spawnSync(process.execPath, [COMMAND, 'setup-play', '19533'], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, 'Story play is already configured.\n');
  assert.equal(read(dir, '.env.play'), before);
});
