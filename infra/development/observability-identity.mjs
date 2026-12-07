// Checkout-local observability identity: a dedicated CA with one server and one client leaf for the
// loopback OTLP receiver, the Grafana metrics scrape password and the stable lock file. Node built-ins
// and the system `openssl` only; knows nothing about Docker. Error messages never carry file contents,
// OpenSSL output or caller input.
import { Buffer } from 'node:buffer';
import { X509Certificate, createPrivateKey, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { RUNTIME_DIR, readPrivateFile } from './host-identity.mjs';

export const OBSERVABILITY_DIR = 'observability';
const METRICS_PASSWORD_LENGTH = 43;
const OPENSSL_TIMEOUT_MS = 15000;

const LEAVES = {
  server: {
    eku: '1.3.6.1.5.5.7.3.1',
    extensions: ['extendedKeyUsage=serverAuth', 'subjectAltName=IP:127.0.0.1'],
    san: 'IP Address:127.0.0.1',
  },
  client: {
    eku: '1.3.6.1.5.5.7.3.2',
    extensions: ['extendedKeyUsage=clientAuth'],
    san: undefined,
  },
};

export function observabilityPaths(root) {
  const runtime = join(resolve(root), RUNTIME_DIR);
  const dir = join(runtime, OBSERVABILITY_DIR);
  return {
    runtime,
    dir,
    lock: join(dir, 'lock'),
    caKey: join(dir, 'ca.key'),
    caCert: join(dir, 'ca.crt'),
    serverKey: join(dir, 'server.key'),
    serverCert: join(dir, 'server.crt'),
    clientKey: join(dir, 'client.key'),
    clientCert: join(dir, 'client.crt'),
    metricsPassword: join(dir, 'grafana-metrics-password'),
  };
}

function processIdentity() {
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  if (!uid || !gid)
    throw new Error('observability requires a nonzero process user and group');
  return { uid, gid };
}

function metadata(path, label) {
  try {
    return lstatSync(path);
  } catch {
    throw new Error(`${label} is missing or unreadable`);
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

function runtimeDirectory(path, uid) {
  const stat = metadata(path, RUNTIME_DIR);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077) !== 0)
    throw new Error(`${RUNTIME_DIR} must be a private owned real directory`);
}

/** True only when the observability directory is wholly absent (setup precondition). */
export function observabilityIdentityAbsent(root) {
  return !exists(observabilityPaths(root).dir);
}

/**
 * Directory and lock metadata only: opens no credential and checks no expiry, so recovery of an owned
 * group does not depend on activation material.
 */
export function validateObservabilityStructure(root) {
  const { uid, gid } = processIdentity();
  const paths = observabilityPaths(root);
  runtimeDirectory(paths.runtime, uid);
  const dir = metadata(paths.dir, 'observability directory');
  if (!dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o7777) !== 0o700)
    throw new Error(
      'observability directory must be an owned real directory of mode 0700',
    );
  const lock = metadata(paths.lock, 'observability lock');
  if (
    !lock.isFile() ||
    lock.uid !== uid ||
    lock.gid !== gid ||
    (lock.mode & 0o7777) !== 0o600
  )
    throw new Error(
      'observability lock must be an owned regular file of mode 0600',
    );
  return { uid, gid, paths };
}

/**
 * The scrape password is group-readable (mode 0640) for the containers' supplementary group, so it has
 * its own bounded no-follow reader instead of widening the private-file reader.
 */
export function readMetricsPassword(root) {
  const { uid, gid, paths } = validateObservabilityStructure(root);
  const label = 'Grafana metrics password';
  let fd;
  try {
    fd = openSync(
      paths.metricsPassword,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    throw new Error(`${label} must be a readable regular file`);
  }
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.uid !== uid ||
      stat.gid !== gid ||
      (stat.mode & 0o7777) !== 0o640
    )
      throw new Error(`${label} must be an owned regular file of mode 0640`);
    // One spare byte exposes an oversized file without reading it whole.
    const buffer = Buffer.alloc(METRICS_PASSWORD_LENGTH + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    const value = buffer.subarray(0, offset).toString('latin1');
    if (
      value.length !== METRICS_PASSWORD_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(value)
    )
      throw new Error(`${label} is malformed`);
    return value;
  } finally {
    closeSync(fd);
  }
}

function assertProject(project) {
  // Compose project grammar, short enough that `<project>-server` fits a certificate CN.
  if (!/^[a-z0-9][a-z0-9_-]{0,56}$/.test(project ?? ''))
    throw new Error('observability project name is invalid');
}

function runOpenssl(openssl, args, options) {
  const result = spawnSync(openssl, args, {
    timeout: OPENSSL_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    env: { PATH: process.env.PATH ?? '' },
    ...options,
  });
  if (result.error || result.status !== 0) return null;
  return result;
}

function generate(openssl, { subject, extensions, issuer, key, cert }) {
  const args = ['req', '-x509', '-newkey', 'ec'];
  args.push('-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '365');
  if (issuer) args.push('-CA', issuer.cert, '-CAkey', issuer.key);
  args.push('-subj', `/CN=${subject}`);
  for (const extension of extensions) args.push('-addext', extension);
  args.push('-keyout', key, '-out', cert);
  if (!runOpenssl(openssl, args, { stdio: 'ignore' }))
    throw new Error(
      `observability certificate generation failed; inspect ${RUNTIME_DIR}/${OBSERVABILITY_DIR} and recover explicitly`,
    );
  chmodSync(key, 0o600);
  chmodSync(cert, 0o600);
}

/**
 * Create the identity exclusively. Never adopts, repairs or rotates; on failure the partial private
 * files stay in place and any later setup refuses because the directory exists.
 */
export function setupObservabilityIdentity(
  root,
  project,
  { openssl = 'openssl' } = {},
) {
  assertProject(project);
  const { uid } = processIdentity();
  const paths = observabilityPaths(root);
  if (!exists(paths.runtime)) mkdirSync(paths.runtime, { mode: 0o700 });
  runtimeDirectory(paths.runtime, uid);
  try {
    mkdirSync(paths.dir, { mode: 0o700 });
  } catch {
    throw new Error(
      'observability identity already exists or cannot be created; setup never adopts, rotates or overwrites it',
    );
  }
  chmodSync(paths.dir, 0o700);
  const previous = process.umask(0o077);
  try {
    writeFileSync(paths.lock, '', { flag: 'wx', mode: 0o600 });
    chmodSync(paths.lock, 0o600);
    const ca = { key: paths.caKey, cert: paths.caCert };
    generate(openssl, {
      ...ca,
      subject: `${project}-ca`,
      extensions: [
        'basicConstraints=critical,CA:true',
        'keyUsage=critical,keyCertSign,cRLSign',
      ],
    });
    for (const [role, leaf] of Object.entries(LEAVES))
      generate(openssl, {
        subject: `${project}-${role}`,
        issuer: ca,
        key: paths[`${role}Key`],
        cert: paths[`${role}Cert`],
        extensions: [
          'basicConstraints=critical,CA:false',
          'keyUsage=critical,digitalSignature',
          ...leaf.extensions,
        ],
      });
    const fd = openSync(paths.metricsPassword, 'wx', 0o600);
    try {
      writeFileSync(fd, randomBytes(32).toString('base64url'));
      fchmodSync(fd, 0o640);
    } finally {
      closeSync(fd);
    }
  } finally {
    process.umask(previous);
  }
  return validateObservabilityIdentity(root, project);
}

function singlePem(path, type, label) {
  const pem = readPrivateFile(path, label);
  const shape = new RegExp(
    `^-----BEGIN ${type}-----\\n[A-Za-z0-9+/=\\n]+-----END ${type}-----\\n$`,
  );
  if (!shape.test(pem)) throw new Error(`${label} must be exactly one PEM`);
  return pem;
}

// Node exposes extended key usage only; OpenSSL reports the basic key usage bits.
function constraints(openssl, pem, label) {
  const result = runOpenssl(
    openssl,
    ['x509', '-noout', '-ext', 'basicConstraints,keyUsage'],
    { input: pem, encoding: 'utf8', maxBuffer: 4096 },
  );
  if (!result) throw new Error(`${label} extensions could not be inspected`);
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('|');
}

function certificate(openssl, paths, role, expected, now) {
  const label = `observability ${role} certificate`;
  const pem = singlePem(paths[`${role}Cert`], 'CERTIFICATE', label);
  let cert;
  let privateKey;
  try {
    cert = new X509Certificate(pem);
  } catch {
    throw new Error(`${label} is malformed`);
  }
  const keyLabel = `observability ${role} private key`;
  const keyPem = singlePem(paths[`${role}Key`], 'PRIVATE KEY', keyLabel);
  try {
    privateKey = createPrivateKey(keyPem);
  } catch {
    throw new Error(`${keyLabel} is malformed`);
  }
  if (!cert.checkPrivateKey(privateKey))
    throw new Error(`${keyLabel} does not match its certificate`);
  if (
    cert.subject !== `CN=${expected.subject}` ||
    cert.ca !== expected.ca ||
    cert.subjectAltName !== expected.san ||
    (cert.keyUsage ?? []).join() !== (expected.eku ?? '') ||
    cert.publicKey.asymmetricKeyType !== 'ec' ||
    cert.publicKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
    constraints(openssl, pem, label) !== expected.constraints
  )
    throw new Error(`${label} does not match this checkout identity`);
  if (now < Date.parse(cert.validFrom) || now > Date.parse(cert.validTo))
    throw new Error(`${label} is not currently valid`);
  return cert;
}

/**
 * Activation validation of every credential against the checkout's own CA. Returns paths and the process
 * identity only, never PEM or password contents.
 */
export function validateObservabilityIdentity(
  root,
  project,
  { now = Date.now(), openssl = 'openssl' } = {},
) {
  assertProject(project);
  const structure = validateObservabilityStructure(root);
  const { paths } = structure;
  const ca = certificate(
    openssl,
    paths,
    'ca',
    {
      subject: `${project}-ca`,
      ca: true,
      constraints:
        'X509v3 Basic Constraints: critical|CA:TRUE|X509v3 Key Usage: critical|Certificate Sign, CRL Sign',
    },
    now,
  );
  if (ca.issuer !== ca.subject || !ca.verify(ca.publicKey))
    throw new Error('observability ca certificate is not validly self-signed');
  for (const [role, leaf] of Object.entries(LEAVES)) {
    const cert = certificate(
      openssl,
      paths,
      role,
      {
        subject: `${project}-${role}`,
        ca: false,
        san: leaf.san,
        eku: leaf.eku,
        constraints:
          'X509v3 Basic Constraints: critical|CA:FALSE|X509v3 Key Usage: critical|Digital Signature',
      },
      now,
    );
    if (!cert.checkIssued(ca) || !cert.verify(ca.publicKey))
      throw new Error(
        `observability ${role} certificate is not signed by the checkout CA`,
      );
  }
  readMetricsPassword(root);
  return structure;
}
