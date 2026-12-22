import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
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
import { after, test } from 'node:test';
import {
  derivedEnv,
  identityAbsent,
  identityPaths,
  setupIdentity,
  validateIdentity,
  waitForApi,
} from './host-identity.mjs';

const roots = [];
function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-dev-identity-'));
  roots.push(root);
  return root;
}
after(() =>
  roots.forEach((root) => rmSync(root, { recursive: true, force: true })),
);

function identity(project = 'offscreen-aaaaaaaaaaaaaaaa') {
  const root = checkout();
  setupIdentity(root, project);
  return { root, project, paths: identityPaths(root) };
}

test('DEV-13 setup creates a private, valid, project-bound identity exactly once', () => {
  const { root, project, paths } = identity();
  assert.equal(statSync(paths.dir).mode & 0o777, 0o700);
  assert.equal(statSync(paths.trust).mode & 0o777, 0o700);
  assert.equal(statSync(paths.cert).mode & 0o777, 0o600);
  assert.equal(statSync(paths.key).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(paths.trust), []);
  assert.equal(validateIdentity(root, project, { key: true }).cert, paths.cert);
  const before = readFileSync(paths.cert, 'utf8');
  assert.throws(() => setupIdentity(root, project), /already exists/);
  assert.equal(readFileSync(paths.cert, 'utf8'), before);
  assert.equal(identityAbsent(root), false);
  assert.equal(identityAbsent(checkout()), true);
});

test('two identities are distinct and bound to their own project', () => {
  const one = identity('offscreen-1111111111111111');
  const two = identity('offscreen-2222222222222222');
  assert.notEqual(
    readFileSync(one.paths.cert, 'utf8'),
    readFileSync(two.paths.cert, 'utf8'),
  );
  assert.throws(
    () => validateIdentity(one.root, two.project),
    /does not match this checkout identity/,
  );
});

test('a failed generation leaves partial private state and refuses implicit retry', () => {
  const root = checkout();
  assert.throws(
    () =>
      setupIdentity(root, 'offscreen-aaaaaaaaaaaaaaaa', {
        openssl: '/nonexistent/openssl',
      }),
    /generation failed/,
  );
  assert.equal(identityAbsent(root), false);
  assert.throws(
    () => setupIdentity(root, 'offscreen-aaaaaaaaaaaaaaaa'),
    /already exists/,
  );
  assert.throws(() => validateIdentity(root, 'offscreen-aaaaaaaaaaaaaaaa'));
});

test('copied, expired, key-mismatched, multi-cert, symlinked and loose-mode identities are refused', () => {
  const { root, project, paths } = identity();
  const other = identity('offscreen-bbbbbbbbbbbbbbbb');
  // expired and not-yet-valid
  assert.throws(
    () => validateIdentity(root, project, { now: Date.now() + 400 * 86400000 }),
    /not currently valid/,
  );
  assert.throws(
    () => validateIdentity(root, project, { now: Date.now() - 86400000 }),
    /not currently valid/,
  );
  // key mismatch affects the API only; Web never opens the key
  const key = readFileSync(paths.key);
  writeFileSync(paths.key, readFileSync(other.paths.key));
  assert.throws(
    () => validateIdentity(root, project, { key: true }),
    /does not match the certificate/,
  );
  assert.ok(validateIdentity(root, project));
  writeFileSync(paths.key, 'not a key');
  assert.ok(validateIdentity(root, project));
  assert.throws(
    () => validateIdentity(root, project, { key: true }),
    /malformed/,
  );
  writeFileSync(paths.key, key);
  chmodSync(paths.key, 0o644);
  assert.throws(
    () => validateIdentity(root, project, { key: true }),
    /group or others/,
  );
  chmodSync(paths.key, 0o600);
  // a copied foreign leaf, two leaves, garbage
  const cert = readFileSync(paths.cert, 'utf8');
  writeFileSync(paths.cert, readFileSync(other.paths.cert));
  assert.throws(
    () => validateIdentity(root, project),
    /does not match this checkout identity/,
  );
  writeFileSync(paths.cert, cert + cert);
  assert.throws(() => validateIdentity(root, project), /exactly one PEM leaf/);
  writeFileSync(
    paths.cert,
    '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n',
  );
  assert.throws(() => validateIdentity(root, project), /malformed/);
  writeFileSync(paths.cert, cert);
  // symlinked leaf
  rmSync(paths.cert);
  symlinkSync(other.paths.cert, paths.cert);
  assert.throws(() => validateIdentity(root, project), /readable regular file/);
  rmSync(paths.cert);
  writeFileSync(paths.cert, cert);
  chmodSync(paths.cert, 0o600);
  // non-empty trust directory, loose directory
  writeFileSync(join(paths.trust, 'extra.pem'), 'x', { mode: 0o600 });
  assert.throws(() => validateIdentity(root, project), /must be empty/);
  rmSync(join(paths.trust, 'extra.pem'));
  chmodSync(paths.dir, 0o755);
  assert.throws(() => validateIdentity(root, project), /group or others/);
  chmodSync(paths.dir, 0o700);
  assert.ok(validateIdentity(root, project, { key: true }));
});

test('DEV-13 derived environments carry paths only and Web never receives the key', () => {
  const { root, paths } = identity();
  assert.deepEqual(derivedEnv(root, 'api'), {
    DEV_API_TLS_CERT_FILE: paths.cert,
    DEV_API_TLS_KEY_FILE: paths.key,
  });
  const web = derivedEnv(root, 'web');
  assert.deepEqual(Object.keys(web).sort(), [
    'NODE_OPTIONS',
    'SSL_CERT_DIR',
    'SSL_CERT_FILE',
  ]);
  assert.equal(web.NODE_OPTIONS, '--use-openssl-ca');
  assert.ok(!JSON.stringify(web).includes('key.pem'));
  assert.throws(() => derivedEnv(root, 'migrate'));
});

function scripted(actions, seen = []) {
  return (options, callback) => {
    seen.push(options);
    const action = actions.shift();
    const req = new EventEmitter();
    req.destroyed = false;
    req.end = () => {
      if (action === 'hang') return;
      setImmediate(() => {
        if (action.code)
          return req.emit(
            'error',
            Object.assign(new Error('x'), { code: action.code }),
          );
        const res = new EventEmitter();
        res.statusCode = action.status;
        res.resume = () => setImmediate(() => res.emit('end'));
        res.destroy = () => {
          void 0;
        };
        callback(res);
      });
    };
    req.destroy = () => {
      req.destroyed = true;
    };
    return req;
  };
}

test('probe retries only refusal and authenticated 503, succeeds only on 200', async () => {
  const seen = [];
  const { paths } = identity();
  const pem = readFileSync(paths.cert, 'utf8');
  await waitForApi({
    certPem: pem,
    port: 3101,
    request: scripted(
      [{ code: 'ECONNREFUSED' }, { status: 503 }, { status: 200 }],
      seen,
    ),
    sleep: async () => {
      void 0;
    },
  });
  assert.equal(seen.length, 3);
  for (const options of seen) {
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.ca, pem);
    assert.equal(options.host, '127.0.0.1');
    assert.equal(options.port, 3101);
    assert.equal(options.method, 'GET');
    assert.equal(options.headers, undefined);
    assert.equal(options.path, '/healthz/ready');
  }
});

test('probe refuses any other status or error without retry, and sanitizes', async () => {
  for (const action of [
    { status: 404 },
    { status: 301 },
    { status: 401 },
    { status: 500 },
    { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' },
    { code: 'ECONNRESET' },
  ]) {
    const seen = [];
    await assert.rejects(
      waitForApi({
        certPem: 'PEM',
        port: 3101,
        request: scripted([action, { status: 200 }], seen),
        sleep: async () => {
          void 0;
        },
      }),
      (error) => {
        assert.doesNotMatch(error.message, /PEM|3101|DEPTH|ECONN/);
        return true;
      },
    );
    assert.equal(seen.length, 1, JSON.stringify(action));
  }
});

test('probe enforces the per-attempt and total monotonic deadlines', async () => {
  const hang = [];
  await assert.rejects(
    waitForApi({
      certPem: 'PEM',
      port: 3101,
      request: scripted(['hang'], hang),
      attemptMs: 20,
      sleep: async () => {
        void 0;
      },
    }),
    /failed|timeout/,
  );
  assert.equal(hang.length, 1);
  let clock = 0;
  const seen = [];
  await assert.rejects(
    waitForApi({
      certPem: 'PEM',
      port: 3101,
      request: (options, callback) =>
        scripted([{ status: 503 }], seen)(options, callback),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms + 1000;
      },
    }),
    /deadline exceeded/,
  );
  assert.ok(seen.length >= 1 && seen.length <= 60);
});

test('DEV-13 real loopback: trusts only the checkout leaf and rejects a different identity', async () => {
  const good = identity();
  const evil = identity();
  const serve = (pair) =>
    new Promise((resolve) => {
      const hits = { n: 0, cookie: false };
      const server = createServer(
        {
          cert: readFileSync(pair.paths.cert),
          key: readFileSync(pair.paths.key),
        },
        (req, res) => {
          hits.n += 1;
          hits.cookie ||=
            'cookie' in req.headers || 'authorization' in req.headers;
          res.statusCode = req.url === '/healthz/ready' ? 200 : 404;
          res.end('{}');
        },
      );
      server.listen(0, '127.0.0.1', () =>
        resolve({ server, hits, port: server.address().port }),
      );
    });
  const ok = await serve(good);
  await waitForApi({
    certPem: readFileSync(good.paths.cert, 'utf8'),
    port: ok.port,
  });
  assert.equal(ok.hits.n, 1);
  assert.equal(ok.hits.cookie, false);
  ok.server.close();
  const foreign = await serve(evil);
  await assert.rejects(
    waitForApi({
      certPem: readFileSync(good.paths.cert, 'utf8'),
      port: foreign.port,
    }),
  );
  assert.equal(foreign.hits.n, 0);
  foreign.server.close();
});
