// The certificate of a checkout, made by the real openssl and used on a real loopback connection.
import assert from 'node:assert/strict';
import {
  chmodSync,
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
    /not currently valid/,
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
