// The egress guard of the end-to-end stack, preloaded into a real Node process. Without it an
// automated browser run could reach a paid provider or GitHub.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';
import { processEnv } from './processes';

const GUARD = join(import.meta.dirname, 'egress-guard.ts');

/** A server of this machine that answers `local`; its port. */
async function localServer(): Promise<string> {
  const server = createServer((_, response) => {
    response.end('local');
  }).listen(0, '127.0.0.1');
  onTestFinished(() => void server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return String(address.port);
}

/** Runs `script` in a process that preloads the guard; what it printed, and what the guard recorded. */
async function guarded(script: string, env: Readonly<Record<string, string>>) {
  const dir = mkdtempSync(join(tmpdir(), 'egress-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const log = join(dir, 'egress.log');
  writeFileSync(log, '');
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--import', GUARD, '--input-type=module', '-e', script],
    { env: processEnv({ OFFSCREEN_E2E_EGRESS_LOG: log, ...env }) },
  );
  return {
    printed: stdout.trim(),
    refused: readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(' ')[1]),
  };
}

test('the preload refuses and records a fetch to another machine', async () => {
  // 192.0.2.1 is TEST-NET-1: nothing is reached even if the guard is not installed.
  const { printed, refused } = await guarded(
    `await fetch('http://192.0.2.1/', { signal: AbortSignal.timeout(2000) })
       .catch((error) => console.log(error.cause?.message));`,
    {},
  );
  expect(printed).toBe('E2E egress refused: 192.0.2.1:80');
  expect(refused).toEqual(['192.0.2.1:80']);
});

test('the preload refuses and records a socket to another machine', async () => {
  const { printed, refused } = await guarded(
    `import net from 'node:net';
     try { net.connect(9, '192.0.2.1').on('error', () => undefined).destroy(); }
     catch (error) { console.log(error.message); }`,
    {},
  );
  expect(printed).toBe('E2E egress refused: 192.0.2.1:9');
  expect(refused).toEqual(['192.0.2.1:9']);
});

test('the preload lets a request to this machine through', async () => {
  const { printed, refused } = await guarded(
    `console.log(await (await fetch('http://127.0.0.1:' + process.env.LOCAL_PORT)).text());`,
    { LOCAL_PORT: await localServer() },
  );
  expect(printed).toBe('local');
  expect(refused).toEqual([]);
});

test('the preload leads the alias to this machine', async () => {
  const { printed, refused } = await guarded(
    `console.log(await (await fetch('http://game-api:3001/')).text());`,
    {
      OFFSCREEN_E2E_HOST_ALIAS: `game-api:3001=127.0.0.1:${await localServer()}`,
    },
  );
  expect(printed).toBe('local');
  expect(refused).toEqual([]);
});
