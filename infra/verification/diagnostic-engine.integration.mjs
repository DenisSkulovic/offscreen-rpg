import assert from 'node:assert/strict';
import process from 'node:process';
import { test } from 'vitest';
import { setTimeout as sleep } from 'node:timers/promises';

import { runCommand } from './diagnostic-engine.mjs';

test(
  'linux group kill reaches a non-detached grandchild',
  { skip: process.platform === 'win32' },
  async () => {
    const script = `
    const { spawn } = require('child_process');
    const child = spawn(process.execPath, ['-e', 'setInterval(() => { void 0; }, 1000)'], { detached: false, stdio: 'ignore' });
    console.log(String(child.pid));
    setInterval(() => { void 0; }, 1000);
  `;
    const result = await runCommand(process.execPath, ['-e', script], {
      timeoutMs: 400,
    });
    assert.equal(result.reason, 'timeout');
    const pid = Number(result.stdout.trim().split('\n')[0]);
    assert.equal(Number.isInteger(pid), true);
    const isAlive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    // A killed process still answers until its new parent has collected it.
    const giveUpAt = Date.now() + 5_000;
    while (isAlive() && Date.now() < giveUpAt) {
      await sleep(20);
    }
    assert.equal(isAlive(), false);
  },
);
