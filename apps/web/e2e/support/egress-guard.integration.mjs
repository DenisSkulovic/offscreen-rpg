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

test('only the exact Next version check is answered locally; the guard still refuses the rest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-'));
  try {
    const check = 'https://registry.npmjs.org/-/package/next/dist-tags';
    const run = (answer) => {
      const log = join(dir, `egress-${answer}.log`);
      writeFileSync(log, '');
      const script = `
        const url = '${check}';
        const tried = async (target, init) => {
          try { return await (await fetch(target, init)).json(); }
          catch { return 'refused'; }
        };
        console.log(JSON.stringify([
          await tried(url),
          await tried(url, { method: 'POST' }),
          await tried(url + '?x=1'),
          await tried('https://registry.npmjs.org/next'),
        ]));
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
          env: {
            PATH: process.env.PATH,
            OFFSCREEN_E2E_EGRESS_LOG: log,
            ...(answer && { OFFSCREEN_E2E_ANSWER_NEXT_VERSION_CHECK: '1' }),
          },
          timeout: 20_000,
          encoding: 'utf8',
        },
      );
      assert.equal(result.status, 0, result.stderr);
      return {
        answers: JSON.parse(result.stdout),
        refused: readFileSync(log, 'utf8').trim().split('\n').length,
      };
    };
    const refused = ['refused', 'refused', 'refused'];

    const workbench = run(true);
    const [local, ...others] = workbench.answers;
    assert.equal(local.latest, local.canary);
    assert.match(local.latest, /^\d+\.\d+\.\d+/);
    assert.deepEqual(others, refused);
    assert.equal(workbench.refused, 3);

    const ordinary = run(false);
    assert.deepEqual(ordinary.answers, ['refused', ...refused]);
    assert.equal(ordinary.refused, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
