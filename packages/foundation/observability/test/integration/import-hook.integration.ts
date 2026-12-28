import { execFile } from 'node:child_process';
import { expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const CHILD = fileURLToPath(
  new URL('../import-hook-child.ts', import.meta.url),
);

test('OBS-62 of two ES modules, only the one that an instrumentation names is wrapped', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [CHILD], {
    timeout: 20_000,
    env: { PATH: process.env.PATH },
  });

  expect(JSON.parse(stdout)).toStrictEqual(['pg']);
});
