// Checkout-local native host identity: one self-signed loopback certificate for the development API,
// private-descriptor reads, derived emission paths and a bounded readiness probe. Node built-ins and the
// system `openssl` only; knows nothing about Docker, frameworks or product code. Error messages never
// carry file contents, OpenSSL output or caller input.
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
} from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

export const RUNTIME_DIR = '.offscreen-dev-runtime';
export const IDENTITY_DIR = 'host-tls';
const SERVER_AUTH_OID = '1.3.6.1.5.5.7.3.1';
const MAX_PRIVATE_FILE_BYTES = 16384;

export function identityPaths(root) {
  const runtime = join(root, RUNTIME_DIR);
  const dir = join(runtime, IDENTITY_DIR);
  return {
    runtime,
    dir,
    cert: join(dir, 'cert.pem'),
    key: join(dir, 'key.pem'),
    trust: join(dir, 'trust-empty'),
  };
}

function owned(stat) {
  return typeof process.getuid !== 'function' || stat.uid === process.getuid();
}

function privateDirectory(path, label) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(`${label} is missing or unreadable`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`${label} must be a real directory`);
  if (!owned(stat)) throw new Error(`${label} must be owned by this user`);
  if ((stat.mode & 0o077) !== 0)
    throw new Error(`${label} must not be accessible by group or others`);
}

/**
 * Read one regular owned private file through a no-follow descriptor. The mode must be exactly
 * 0600 or 0400; the read is bounded and the descriptor is always closed.
 */
export function readPrivateFile(path, label) {
  let fd;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    throw new Error(`${label} must be a readable regular file`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error(`${label} must be a regular file`);
    if (!owned(stat)) throw new Error(`${label} must be owned by this user`);
    if ((stat.mode & 0o077) !== 0)
      throw new Error(`${label} must not be readable by group or others`);
    if ((stat.mode & 0o777) !== 0o600 && (stat.mode & 0o777) !== 0o400)
      throw new Error(`${label} must have mode 0600 or 0400`);
    if (stat.size > MAX_PRIVATE_FILE_BYTES)
      throw new Error(`${label} is too large`);
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    return buffer.subarray(0, offset).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

/** True only when the identity directory is wholly absent (setup precondition). */
export function identityAbsent(root) {
  return !exists(identityPaths(root).dir);
}

/**
 * Create the identity exclusively. Never adopts, rotates or replaces; on failure the partial private
 * files stay in place and any later setup refuses because the directory exists.
 */
export function setupIdentity(root, project, { openssl = 'openssl' } = {}) {
  const paths = identityPaths(root);
  if (!exists(paths.runtime)) mkdirSync(paths.runtime, { mode: 0o700 });
  privateDirectory(paths.runtime, RUNTIME_DIR);
  try {
    mkdirSync(paths.dir, { mode: 0o700 });
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new Error(
        'host identity already exists; setup never adopts, rotates or overwrites it',
        { cause: error },
      );
    throw new Error('host identity directory could not be created', {
      cause: error,
    });
  }
  chmodSync(paths.dir, 0o700);
  mkdirSync(paths.trust, { mode: 0o700 });
  chmodSync(paths.trust, 0o700);
  const previous = process.umask(0o077);
  let result;
  try {
    result = spawnSync(
      openssl,
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-nodes',
        '-days',
        '365',
        '-subj',
        `/CN=${project}`,
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-addext',
        'basicConstraints=critical,CA:false',
        '-addext',
        'keyUsage=critical,digitalSignature',
        '-addext',
        'extendedKeyUsage=serverAuth',
        '-keyout',
        paths.key,
        '-out',
        paths.cert,
      ],
      {
        timeout: 15000,
        stdio: 'ignore',
        env: { PATH: process.env.PATH ?? '' },
      },
    );
  } finally {
    process.umask(previous);
  }
  if (result.error || result.status !== 0)
    throw new Error(
      'host certificate generation failed; inspect .offscreen-dev-runtime/host-tls and recover explicitly',
    );
  chmodSync(paths.key, 0o600);
  chmodSync(paths.cert, 0o600);
  return validateIdentity(root, project, { key: true });
}

/**
 * Validate the existing identity. `key: true` (API only) also reads the private key and proves it matches
 * the leaf; Web validation never opens the key.
 */
export function validateIdentity(
  root,
  project,
  { key = false, now = Date.now() } = {},
) {
  const paths = identityPaths(root);
  privateDirectory(paths.runtime, RUNTIME_DIR);
  privateDirectory(paths.dir, 'host identity directory');
  privateDirectory(paths.trust, 'host trust directory');
  if (readdirSync(paths.trust).length !== 0)
    throw new Error('host trust directory must be empty');
  const certPem = readPrivateFile(paths.cert, 'host certificate');
  const blocks = certPem.match(/-----BEGIN [A-Z ]+-----/g) ?? [];
  if (blocks.length !== 1 || blocks[0] !== '-----BEGIN CERTIFICATE-----')
    throw new Error('host certificate must be exactly one PEM leaf');
  let cert;
  try {
    cert = new X509Certificate(certPem);
  } catch {
    throw new Error('host certificate is malformed');
  }
  const details = cert.publicKey.asymmetricKeyDetails;
  if (
    cert.subject !== `CN=${project}` ||
    cert.issuer !== cert.subject ||
    cert.ca !== false ||
    cert.subjectAltName !== 'IP Address:127.0.0.1' ||
    !cert.keyUsage?.includes(SERVER_AUTH_OID) ||
    cert.publicKey.asymmetricKeyType !== 'ec' ||
    details?.namedCurve !== 'prime256v1'
  )
    throw new Error('host certificate does not match this checkout identity');
  if (now < Date.parse(cert.validFrom) || now > Date.parse(cert.validTo))
    throw new Error('host certificate is not currently valid');
  if (!cert.verify(cert.publicKey))
    throw new Error('host certificate is not validly self-signed');
  if (key) {
    const keyPem = readPrivateFile(paths.key, 'host private key');
    let privateKey;
    try {
      privateKey = createPrivateKey(keyPem);
    } catch {
      throw new Error('host private key is malformed');
    }
    if (!cert.checkPrivateKey(privateKey))
      throw new Error('host private key does not match the certificate');
  }
  return { ...paths, certPem };
}

/** Derived environment entries (never contents) for one admitted child. */
export function derivedEnv(root, role) {
  const paths = identityPaths(root);
  if (role === 'api')
    return {
      DEV_API_TLS_CERT_FILE: paths.cert,
      DEV_API_TLS_KEY_FILE: paths.key,
    };
  if (role === 'web')
    return {
      NODE_OPTIONS: '--use-openssl-ca',
      SSL_CERT_FILE: paths.cert,
      SSL_CERT_DIR: paths.trust,
    };
  throw new Error('role has no host identity');
}

function attempt(request, options, ms) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let req;
    let res;
    let timer;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      res?.destroy();
      req?.destroy();
      fn(value);
    };
    timer = setTimeout(() => finish(reject, { kind: 'timeout' }), ms);
    try {
      req = request(options, (response) => {
        res = response;
        response.on('error', () => finish(reject, { kind: 'transport' }));
        response.on('close', () => {
          if (!settled) finish(reject, { kind: 'transport' });
        });
        response.on('end', () => finish(resolve, response.statusCode));
        response.resume();
      });
    } catch {
      finish(reject, { kind: 'transport' });
      return;
    }
    req.on('error', (error) =>
      finish(reject, {
        kind: error?.code === 'ECONNREFUSED' ? 'refused' : 'transport',
      }),
    );
    req.end();
  });
}

/**
 * Bounded no-cookie readiness: GET https://127.0.0.1:<port>/healthz/ready trusting only the leaf. Retries
 * only a refused connection or an authenticated 503; success is exactly 200; anything else (or the
 * total deadline) throws a sanitized error.
 */
export async function waitForApi({
  certPem,
  port,
  request = httpsRequest,
  now = () => performance.now(),
  sleep = (ms) => delay(ms),
  deadlineMs = 60000,
  attemptMs = 1000,
  retryMs = 250,
}) {
  const start = now();
  for (;;) {
    const remaining = deadlineMs - (now() - start);
    if (remaining <= 0) throw new Error('host API readiness deadline exceeded');
    let outcome;
    try {
      const status = await attempt(
        request,
        {
          method: 'GET',
          host: '127.0.0.1',
          port,
          path: '/healthz/ready',
          ca: certPem,
          rejectUnauthorized: true,
          agent: false,
        },
        Math.min(attemptMs, remaining),
      );
      if (status === 200) return;
      if (status !== 503)
        throw new Error('host API readiness returned an unexpected status');
      outcome = 'retry';
    } catch (error) {
      if (error?.kind === 'refused') outcome = 'retry';
      else if (error instanceof Error) throw error;
      else throw new Error('host API readiness failed', { cause: error });
    }
    if (outcome === 'retry') {
      if (deadlineMs - (now() - start) <= retryMs)
        throw new Error('host API readiness deadline exceeded');
      await sleep(retryMs);
    }
  }
}
