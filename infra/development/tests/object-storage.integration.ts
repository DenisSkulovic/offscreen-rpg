// The expiry rule of a checkout's own object store, on the real store: what it keeps and which new
// object gets a lifetime, which no stand-in can show (DEV-89, DEV-90). Needs Docker with the pinned images.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    z.looseObject({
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
    // A second identity that may only read, as the store beside the cluster has more than one: the
    // rule is set with the first.
    const identities = '.offscreen-dev-runtime/objects/s3.json';
    const [first] = Identities.parse(
      JSON.parse(launcher.read(identities)),
    ).identities;
    const reader = {
      name: 'reader',
      credentials: [{ accessKey: 'reader', secretKey: 'reader-secret' }],
      actions: [`Read:${BUCKET}`],
    };
    chmodSync(join(launcher.tree, identities), 0o600);
    writeFileSync(
      join(launcher.tree, identities),
      `${JSON.stringify({ identities: [first, reader] })}\n`,
    );
    chmodSync(join(launcher.tree, identities), 0o444);
    const [keys] = first.credentials;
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

test(
  'DEV-90 a store that does not answer fails the rule after its time limit, which names the request',
  { timeout: 120_000 },
  async () => {
    const name = `expiry-spec-${randomBytes(4).toString('hex')}`;
    const image = /image: (chrislusf\/seaweedfs@\S+)/.exec(
      readFileSync(join(REPO, 'compose.objects.yaml'), 'utf8'),
    )?.[1];
    assert.ok(image);
    await run('docker', [
      ...['run', '--detach', '--name', name, '--network', 'none'],
      ...['--entrypoint', 'sleep', image, '300'],
    ]);
    onTestFinished(async () => {
      await run('docker', ['rm', '--force', '--volumes', name]);
    });
    const script = readFileSync(
      join(REPO, 'infra/development/object-storage-expiry.sh'),
      'utf8',
    );
    // Stand-ins in front of the real programs; the one named in `silent` never answers.
    const attempt = (silent: 'weed' | 'curl') => {
      const prepare = `mkdir -p /tmp/bin /etc/offscreen
echo '{"accessKey":"k","secretKey":"s"}' > /etc/offscreen/s3.json
printf '#!/bin/sh\\necho ${BUCKET}\\n' > /tmp/bin/weed
printf '#!/bin/sh\\nprintf 200\\n' > /tmp/bin/curl
printf '#!/bin/sh\\nexec sleep 60\\n' > /tmp/bin/${silent}
chmod +x /tmp/bin/*
PATH=/tmp/bin:$PATH STORE_WAIT=2 exec sh -s -- ${BUCKET} 5`;
      return spawnSync(
        'docker',
        [
          'exec',
          '--interactive',
          name,
          'sh',
          '-c',
          `cat > /tmp/script
${prepare} < /tmp/script`,
        ],
        { input: script, encoding: 'utf8', timeout: 20_000 },
      );
    };
    for (const [silent, request] of [
      ['weed', 's3.bucket.list'],
      ['curl', `PUT /${BUCKET}?lifecycle=`],
    ] as const) {
      const { status, stderr } = attempt(silent);
      assert.equal(status, 1, `${silent}: ${stderr}`);
      assert.ok(stderr.includes(`no answer to ${request}`), stderr);
    }
  },
);
