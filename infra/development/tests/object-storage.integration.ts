// The expiry rule of a checkout's own object store, on the real store: what it keeps and which new
// object gets a lifetime, which no stand-in can show (DEV-89, DEV-90). Needs Docker with the pinned images.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { onTestFinished, test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { setupService } from '../config/services.ts';
import { freePort } from './free-port.ts';
import { createLauncher } from './launcher.fixture.ts';

const run = promisify(execFile);

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const BUCKET = 'offscreen-dev';

const Environment = z.object({
  services: z.object({
    objectStorage: z.object({
      external: z.object({ payloadExpiry: z.string() }),
    }),
  }),
});

/** The one identity of the store, as setup writes it. */
const Identities = z.object({
  identities: z.tuple([
    z.object({
      credentials: z.tuple([
        z.object({ accessKey: z.string(), secretKey: z.string() }),
      ]),
    }),
  ]),
});

/** The period that the release of the local cluster declares (OS-8), in days. */
const releaseDays = (): number => {
  const kind = Environment.parse(
    parse(
      readFileSync(
        join(REPO, 'infra/kubernetes/environments/kind.yaml'),
        'utf8',
      ),
    ),
  );
  return Number.parseInt(
    kind.services.objectStorage.external.payloadExpiry,
    10,
  );
};

test(
  'DEV-89 DEV-90 up gives a bucket that exists already a rule for the payloads alone, and again changes nothing',
  { timeout: 300_000 },
  async () => {
    const launcher = await createLauncher({ docker: 'real' });
    // The real one, where this machine has it: Docker Desktop reports mounts under names of its own.
    rmSync(join(launcher.bin, 'wslpath'));
    launcher.write(
      'compose.objects.yaml',
      readFileSync(join(REPO, 'compose.objects.yaml'), 'utf8'),
      0o644,
    );
    setupService(launcher.tree, 'objects', await freePort());
    onTestFinished(async () => {
      await run('docker', [
        ...['compose', '--project-name', launcher.project],
        ...['down', '--volumes', '--timeout', '5'],
      ]);
    });
    const inStore = async (script: string): Promise<string> => {
      const { stdout } = await run('docker', [
        ...['exec', `${launcher.project}-objects-1`, 'sh', '-c', script],
      ]);
      return stdout;
    };
    const [keys] = Identities.parse(
      JSON.parse(launcher.read('.offscreen-dev-runtime/objects/s3.json')),
    ).identities[0].credentials;
    const s3 = (method: string, path: string, data = ''): Promise<string> =>
      inStore(
        `curl -sS --fail --aws-sigv4 aws:amz:us-east-1:s3 --user '${keys.accessKey}:${keys.secretKey}' -X ${method} ${data && `--data-binary ${data}`} 'http://127.0.0.1:8333${path}'`,
      );
    const store = (key: string) => s3('PUT', `/${BUCKET}/${key}`, 'text');
    /** The seconds that the object lives, 0 for good. */
    const lifetime = async (key: string): Promise<number> => {
      const meta = await inStore(
        `echo 'fs.meta.cat /buckets/${BUCKET}/${key}' | weed shell`,
      );
      return Number(/"ttlSec": *(\d+)/.exec(meta)?.[1]);
    };
    const rules = () => s3('GET', `/${BUCKET}?lifecycle=`);
    const up = () => launcher.succeeds(['service', 'objects', 'up']);

    // No bucket yet: up starts the store and makes none (DEV-11).
    await up();
    assert.doesNotMatch(
      await inStore('echo s3.bucket.list | weed shell'),
      new RegExp(BUCKET),
    );
    await inStore(`echo 's3.bucket.create -name ${BUCKET}' | weed shell`);
    await store('temporal/dev-spec/before');

    await up();
    const inForce = await rules();
    assert.equal(inForce.match(/<Rule>/g)?.length, 1, inForce);
    assert.match(inForce, /<Prefix>temporal\/<\/Prefix>/);
    assert.match(inForce, /<Status>Enabled<\/Status>/);
    assert.match(inForce, new RegExp(`<Days>${String(releaseDays())}</Days>`));

    const payload = 'temporal/dev-spec/after';
    await store(payload);
    assert.equal(await lifetime(payload), releaseDays() * 86_400);
    // Pictures, also behind a prefix, and names that only look like the payloads'.
    for (const other of [
      'image-jobs/picture',
      'image-jobs/temporal/picture',
      'temporal-pictures/picture',
      'stories/temporal/picture',
    ]) {
      await store(other);
      assert.equal(await lifetime(other), 0, other);
    }
    assert.equal(await lifetime('temporal/dev-spec/before'), 0);

    await up();
    assert.equal(await rules(), inForce);
    assert.equal(await lifetime(payload), releaseDays() * 86_400);
    assert.equal(await s3('GET', `/${BUCKET}/${payload}`), 'text');
  },
);
