// The certificate of a checkout, made by the real openssl and used on a real loopback connection.
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, onTestFinished, test } from 'vitest';
import {
  identityAbsent,
  identityPaths,
  setupIdentity,
  validateIdentity,
} from './host-identity.ts';
import { initializeHostIdentity, setupHost } from './config/host.ts';
import { projectName } from './config/checkout.ts';
import { expireIdentity } from './tests/launcher.fixture.ts';
import { waitForApi } from './host-readiness.ts';

const roots: string[] = [];
function checkout(): string {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-dev-identity-'));
  roots.push(root);
  return root;
}
afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const PROJECT = 'offscreen-aaaaaaaaaaaaaaaa';

const DAY = 86_400_000;

function identity(project = PROJECT) {
  const root = checkout();
  setupIdentity(root, project);
  return { root, paths: identityPaths(root) };
}

test('DEV-13 setup creates a private, valid, project-bound identity', () => {
  const { root, paths } = identity();
  const mode = (path: string) => statSync(path).mode & 0o777;
  assert.equal(mode(paths.dir), 0o700);
  assert.equal(mode(paths.trust), 0o700);
  assert.equal(mode(paths.cert), 0o600);
  assert.equal(mode(paths.key), 0o600);
  assert.deepEqual(readdirSync(paths.trust), []);
  assert.equal(validateIdentity(root, PROJECT, { key: true }).cert, paths.cert);
});

test('DEV-13 setup creates an identity exactly once', () => {
  const root = checkout();
  assert.equal(identityAbsent(root), true);
  setupIdentity(root, PROJECT);
  assert.equal(identityAbsent(root), false);
  const { cert } = identityPaths(root);
  const before = readFileSync(cert, 'utf8');
  assert.throws(() => setupIdentity(root, PROJECT), /already exists/);
  assert.equal(readFileSync(cert, 'utf8'), before);
});

test.each([
  ['expired', 400 * DAY],
  ['not yet valid', -DAY],
])('an identity that is %s is refused', (_, offset) => {
  const { root } = identity();
  assert.throws(
    () => validateIdentity(root, PROJECT, { now: Date.now() + offset }),
    /certificate (has expired|is not valid yet)/,
  );
});

test('an identity of another checkout is refused', () => {
  const { root } = identity('offscreen-bbbbbbbbbbbbbbbb');
  assert.throws(
    () => validateIdentity(root, PROJECT),
    /does not match this checkout identity/,
  );
});

test('another key is refused for the API, and Web never opens the key', () => {
  const { root, paths } = identity();
  writeFileSync(paths.key, readFileSync(identity().paths.key));
  assert.throws(
    () => validateIdentity(root, PROJECT, { key: true }),
    /does not match the certificate/,
  );
  assert.equal(validateIdentity(root, PROJECT).cert, paths.cert);
});

type Paths = ReturnType<typeof identity>['paths'];

test.each<[string, (paths: Paths) => void, RegExp]>([
  [
    'a malformed key',
    ({ key }) => {
      writeFileSync(key, 'not a key');
    },
    /private key is malformed/,
  ],
  [
    'a key others can read',
    ({ key }) => {
      chmodSync(key, 0o644);
    },
    /private key must not be readable by group or others/,
  ],
  [
    'two certificates in one file',
    ({ cert }) => {
      const leaf = readFileSync(cert, 'utf8');
      writeFileSync(cert, leaf + leaf);
    },
    /exactly one PEM leaf/,
  ],
  [
    'a malformed certificate',
    ({ cert }) => {
      writeFileSync(
        cert,
        '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n',
      );
    },
    /certificate is malformed/,
  ],
  [
    'a symbolic link to a certificate',
    ({ cert }) => {
      rmSync(cert);
      symlinkSync(identity().paths.cert, cert);
    },
    /certificate must be a readable regular file/,
  ],
  [
    'a further trusted certificate',
    ({ trust }) => {
      writeFileSync(join(trust, 'extra.pem'), 'x');
    },
    /must be empty/,
  ],
  [
    'a folder others can open',
    ({ dir }) => {
      chmodSync(dir, 0o755);
    },
    /directory must not be accessible by group or others/,
  ],
])('an identity with %s is refused', (_, damage, why) => {
  const { root, paths } = identity();
  damage(paths);
  assert.throws(() => validateIdentity(root, PROJECT, { key: true }), why);
});

/** An API on loopback with this identity; `seen` holds the headers of each request it got. */
async function serve({ paths }: ReturnType<typeof identity>) {
  const seen: string[][] = [];
  const server = createServer(
    { cert: readFileSync(paths.cert), key: readFileSync(paths.key) },
    (request, response) => {
      seen.push(Object.keys(request.headers));
      response.statusCode = request.url === '/healthz/ready' ? 200 : 404;
      response.end('{}');
    },
  );
  onTestFinished(() => {
    server.close();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  return { port: address.port, seen };
}

test('DEV-13 real loopback: the checkout’s certificate is trusted, and no credential is sent', async () => {
  const own = identity();
  const { port, seen } = await serve(own);
  await waitForApi({ certPem: readFileSync(own.paths.cert, 'utf8'), port });
  assert.deepEqual(seen, [['host', 'connection']]);
});

test('DEV-13 real loopback: a different identity gets no request', async () => {
  const { port, seen } = await serve(identity());
  await assert.rejects(
    waitForApi({
      certPem: readFileSync(identity().paths.cert, 'utf8'),
      port,
    }),
    { message: 'host API readiness failed' },
  );
  assert.deepEqual(seen, []);
});

/** A checkout with its settings and its certificate. */
function setUpCheckout() {
  const root = checkout();
  setupHost(root, {
    context: 'ctx',
    webPort: '3100',
    apiPort: '3101',
    postgresPort: '15432',
  });
  return { root, paths: identityPaths(root) };
}

const settings = (root: string) =>
  ['.env.compose', '.env.postgres', '.env.api', '.env.migrate', '.env.web'].map(
    (name) => readFileSync(join(root, name), 'utf8'),
  );

const identityFiles = ({ cert, key }: Paths) =>
  [cert, key].map((path) => [statSync(path).mode, readFileSync(path, 'utf8')]);

test('DEV-65 an expired certificate and its key are replaced, and nothing else changes', () => {
  const { root, paths } = setUpCheckout();
  expireIdentity(root);
  const before = identityFiles(paths);
  const kept = settings(root);
  initializeHostIdentity(root);
  const after = identityFiles(paths);
  assert.notEqual(after[0]?.[1], before[0]?.[1]);
  assert.notEqual(after[1]?.[1], before[1]?.[1]);
  assert.deepEqual(settings(root), kept);
  validateIdentity(root, projectName(root), { key: true });
  for (const path of [paths.cert, paths.key]) {
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
  assert.deepEqual(readdirSync(paths.runtime), ['host-tls']);
});

test('DEV-65 a renewal that stopped after the new key is finished by the same command', () => {
  const { root, paths } = setUpCheckout();
  expireIdentity(root);
  writeFileSync(paths.key, readFileSync(identity().paths.key));
  initializeHostIdentity(root);
  validateIdentity(root, projectName(root), { key: true });
});

test.each<[string, (paths: Paths) => void, RegExp]>([
  [
    'is of another checkout',
    ({ cert }) => {
      writeFileSync(cert, readFileSync(identity().paths.cert));
    },
    /does not match this checkout/,
  ],
  [
    'is a symbolic link',
    ({ cert }) => {
      const copy = identity().paths.cert;
      writeFileSync(copy, readFileSync(cert));
      rmSync(cert);
      symlinkSync(copy, cert);
    },
    /certificate must be a readable regular file/,
  ],
  [
    'can be read by others',
    ({ cert }) => {
      chmodSync(cert, 0o644);
    },
    /certificate must not be readable by group or others; run: chmod 600 /,
  ],
  [
    'is malformed',
    ({ cert }) => {
      writeFileSync(cert, 'not a certificate');
    },
    /exactly one PEM leaf/,
  ],
  [
    'has a key that is no key',
    ({ key }) => {
      writeFileSync(key, 'not a key');
    },
    /private key is malformed/,
  ],
  [
    'has a key that others can read',
    ({ key }) => {
      chmodSync(key, 0o644);
    },
    /private key must not be readable by group or others/,
  ],
  [
    'has a key that is a symbolic link',
    ({ key }) => {
      rmSync(key);
      symlinkSync(identity().paths.key, key);
    },
    /private key must be a readable regular file/,
  ],
  [
    'trusts a further certificate',
    ({ trust }) => {
      writeFileSync(join(trust, 'extra.pem'), 'x');
    },
    /trust directory must be empty/,
  ],
])(
  'DEV-65 an expired identity that %s is refused and left as it is',
  (_, damage, why) => {
    const { root, paths } = setUpCheckout();
    expireIdentity(root);
    damage(paths);
    const before = identityFiles(paths);
    assert.throws(() => {
      initializeHostIdentity(root);
    }, why);
    assert.deepEqual(identityFiles(paths), before);
  },
);

test.each<[string, number, RegExp]>([
  [
    'has not expired',
    0,
    /host identity already exists and its certificate has not expired/,
  ],
  [
    'is not valid yet',
    -2 * DAY,
    /certificate is not valid yet; check this computer's clock/,
  ],
])(
  'DEV-65 a certificate that %s is refused and left as it is',
  (_, shift, why) => {
    const { root, paths } = setUpCheckout();
    const before = identityFiles(paths);
    assert.throws(() => {
      initializeHostIdentity(root, { now: Date.now() + shift });
    }, why);
    assert.deepEqual(identityFiles(paths), before);
  },
);

test('DEV-64 an expired certificate is called expired, with the command that renews it', () => {
  const { root } = setUpCheckout();
  expireIdentity(root);
  assert.throws(() => validateIdentity(root, projectName(root)), {
    message:
      "the API's certificate has expired; run: bash scripts/dev.sh host-identity, then start pnpm dev again",
  });
});

test('DEV-65 the checkout’s certificate with a key that does not match it is replaced, as two renewals at once can leave it', () => {
  const { root, paths } = setUpCheckout();
  writeFileSync(paths.key, readFileSync(identity().paths.key));
  assert.throws(
    () => validateIdentity(root, projectName(root), { key: true }),
    {
      message:
        'host private key does not match the certificate; run: bash scripts/dev.sh host-identity, then start pnpm dev again',
    },
  );
  const before = identityFiles(paths);
  initializeHostIdentity(root);
  assert.notDeepEqual(identityFiles(paths), before);
  validateIdentity(root, projectName(root), { key: true });
});

test('DEV-65 another checkout’s certificate that has not expired stays refused', () => {
  const { root, paths } = setUpCheckout();
  writeFileSync(paths.cert, readFileSync(identity().paths.cert));
  const before = identityFiles(paths);
  assert.throws(() => {
    initializeHostIdentity(root);
  }, /does not match this checkout/);
  assert.deepEqual(identityFiles(paths), before);
});

test('DEV-65 a failing openssl leaves the old pair, and the refusal says so', () => {
  const { root, paths } = setUpCheckout();
  expireIdentity(root);
  const before = identityFiles(paths);
  assert.throws(
    () => {
      initializeHostIdentity(root, { openssl: 'false' });
    },
    {
      message:
        'host certificate generation failed; the old certificate and key are unchanged',
    },
  );
  assert.deepEqual(identityFiles(paths), before);
  assert.deepEqual(readdirSync(paths.runtime), ['host-tls']);
});

test('DEV-65 a renewal removes the folder that a killed one left, and no other', () => {
  const { root, paths } = setUpCheckout();
  expireIdentity(root);
  for (const name of ['host-tls-new-left', 'data']) {
    mkdirSync(join(paths.runtime, name), { mode: 0o700 });
  }
  initializeHostIdentity(root);
  assert.deepEqual(readdirSync(paths.runtime).sort(), ['data', 'host-tls']);
});
