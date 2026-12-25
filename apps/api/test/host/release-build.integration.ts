// The release compilation that `infra/images/Dockerfile.api` puts into the image, made here for real.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { onTestFinished, test } from 'vitest';

const PACKAGE = fileURLToPath(new URL('../../', import.meta.url));

test('API-2 the release build holds the entry point and no developer inspection route', async () => {
  const out = await mkdtemp(join(tmpdir(), 'api-release-'));
  onTestFinished(() => rm(out, { recursive: true }));

  await promisify(execFile)(
    'pnpm',
    ['exec', 'tsc', '-p', 'tsconfig.release.json', '--outDir', out],
    { cwd: PACKAGE },
  );

  const built = await readdir(out, { recursive: true });
  assert.ok(built.includes('src/main.js'), 'no entry point was built');
  assert.deepEqual(
    built.filter((file) => /dev-main|dev-stories|local-inspection/.test(file)),
    [],
  );
});
