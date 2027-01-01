// The launcher's temporal commands on a real Docker: what a restart of the server's container alone
// leaves behind, which no stand-in can show. Needs Docker with the pinned images.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { onTestFinished, test, vi } from 'vitest';
import { setupService } from '../config/services.ts';
import { freePort } from './free-port.ts';
import { createLauncher } from './launcher.fixture.ts';

const run = promisify(execFile);

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const pageStatus = (port: string): Promise<number> =>
  fetch(`http://127.0.0.1:${port}/`, {
    signal: AbortSignal.timeout(5000),
  }).then(
    ({ status }) => status,
    () => 0,
  );

test(
  'DEV-3 DEV-49 after the server alone restarted, status says so and up brings the page back',
  { timeout: 300_000 },
  async () => {
    const launcher = await createLauncher({ docker: 'real' });
    for (const file of [
      'compose.temporal.yaml',
      'infra/development/temporal-relay.cfg',
    ]) {
      launcher.write(file, readFileSync(join(REPO, file), 'utf8'), 0o644);
    }
    const port = await freePort();
    setupService(launcher.tree, 'temporal', await freePort(), port);
    onTestFinished(async () => {
      await run('docker', [
        ...['compose', '--project-name', launcher.project],
        ...['down', '--volumes', '--timeout', '5'],
      ]);
    });
    await launcher.succeeds(['service', 'temporal', 'up']);
    assert.equal(await pageStatus(port), 200);

    const server = `${launcher.project}-temporal-1`;
    await run('docker', ['restart', server]);
    await vi.waitFor(
      async () => {
        const { stdout } = await run('docker', [
          ...['inspect', '--format', '{{.State.Health.Status}}', server],
        ]);
        assert.equal(stdout.trim(), 'healthy');
      },
      { timeout: 60_000, interval: 500 },
    );
    const { stdout } = await launcher.run(['status']);
    assert.match(stdout, /^temporal +not healthy /m);

    await launcher.succeeds(['service', 'temporal', 'up']);
    assert.equal(await pageStatus(port), 200);
  },
);
