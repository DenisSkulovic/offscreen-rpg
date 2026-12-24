// The egress guard of the end-to-end stack, preloaded into a real Node process.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

test('the preload refuses a non-loopback fetch and socket, records them and applies the alias', () => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-'));
  try {
    const log = join(dir, 'egress.log');
    writeFileSync(log, '');
    // 192.0.2.1 is TEST-NET-1: nothing is sent even if the guard failed to install.
    const script = `
      import http from 'node:http';
      import net from 'node:net';
      const server = http.createServer((q, s) => s.end('ok'));
      await new Promise((done) => server.listen(0, '127.0.0.1', done));
      process.env.PORT = String(server.address().port);
      let refused = 0;
      await fetch('http://192.0.2.1/', { signal: AbortSignal.timeout(2000) }).catch(() => refused++);
      try { net.connect(9, '192.0.2.1').on('error', () => { void 0; }).destroy(); } catch { refused++; }
      const local = await (await fetch('http://127.0.0.1:' + process.env.PORT)).text();
      server.close();
      if (refused !== 2 || local !== 'ok') process.exit(1);
    `;
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(join(here, 'egress-guard.ts')).href,
        '--input-type=module',
        '-e',
        script,
      ],
      {
        env: { PATH: process.env.PATH, OFFSCREEN_E2E_EGRESS_LOG: log },
        timeout: 20_000,
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2);

    const aliased = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(join(here, 'egress-guard.ts')).href,
        '--input-type=module',
        '-e',
        `import http from 'node:http';
         const server = http.createServer((q, s) => s.end('api'));
         server.listen(Number(process.env.ALIAS_PORT), '127.0.0.1', async () => {
           const body = await (await fetch('http://game-api:3001/')).text();
           server.close();
           if (body !== 'api') process.exit(1);
         });`,
      ],
      {
        env: {
          PATH: process.env.PATH,
          OFFSCREEN_E2E_EGRESS_LOG: log,
          OFFSCREEN_E2E_HOST_ALIAS: 'game-api:3001=127.0.0.1:47931',
          ALIAS_PORT: '47931',
        },
        timeout: 20_000,
        encoding: 'utf8',
      },
    );
    assert.equal(aliased.status, 0, aliased.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
