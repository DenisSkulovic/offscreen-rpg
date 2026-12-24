// Checkout-local native host identity: one self-signed loopback certificate for the development API,
// private-descriptor reads, derived emission paths and a bounded readiness probe. Node built-ins and the
// system `openssl` only; knows nothing about Docker, frameworks or product code. Error messages never
// carry file contents, OpenSSL output or caller input.
import { X509Certificate, createPrivateKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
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
import type { Stats } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import type { RequestOptions } from 'node:https';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { codeOf } from './errors.ts';

export const RUNTIME_DIR = '.offscreen-dev-runtime';
const IDENTITY_DIR = 'host-tls';
const SERVER_AUTH_OID = '1.3.6.1.5.5.7.3.1';
const MAX_PRIVATE_FILE_BYTES = 16384;

interface IdentityPaths {
  readonly runtime: string;
  readonly dir: string;
  readonly cert: string;
  readonly key: string;
  readonly trust: string;
}

export interface IdentityOptions {
  /** The program that makes the certificate. */
  readonly openssl?: string;
}

/** The part of Node's HTTPS request that the readiness probe uses. */
interface ProbeRequest {
  on(event: 'error', listener: (error: Error) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}
interface ProbeResponse {
  readonly statusCode?: number | undefined;
  on(event: 'error' | 'close' | 'end', listener: () => void): unknown;
  resume(): unknown;
  destroy(): unknown;
}
export type SendProbe = (
  options: RequestOptions,
  onResponse: (response: ProbeResponse) => void,
) => ProbeRequest;

export interface ProbeOptions {
  readonly certPem: string;
  readonly port: number;
  readonly request?: SendProbe;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<unknown>;
  readonly deadlineMs?: number;
  readonly attemptMs?: number;
  readonly retryMs?: number;
}

export function identityPaths(root: string): IdentityPaths {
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

function owned(stat: Stats): boolean {
  return typeof process.getuid !== 'function' || stat.uid === process.getuid();
}

function privateDirectory(path: string, label: string): void {
  let stat: Stats;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(`${label} is missing or unreadable`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`${label} must be a real directory`);
  }
  if (!owned(stat)) {
    throw new Error(`${label} must be owned by this user`);
  }
  if ((stat.mode & 0o077) !== 0) {
    throw new Error(`${label} must not be accessible by group or others`);
  }
}

/**
 * Read one regular owned private file through a no-follow descriptor. The mode must be exactly
 * 0600 or 0400; the read is bounded and the descriptor is always closed.
 */
export function readPrivateFile(path: string, label: string): string {
  let fd: number;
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
    if (!stat.isFile()) {
      throw new Error(`${label} must be a regular file`);
    }
    if (!owned(stat)) {
      throw new Error(`${label} must be owned by this user`);
    }
    if ((stat.mode & 0o077) !== 0) {
      throw new Error(`${label} must not be readable by group or others`);
    }
    if ((stat.mode & 0o777) !== 0o600 && (stat.mode & 0o777) !== 0o400) {
      throw new Error(`${label} must have mode 0600 or 0400`);
    }
    if (stat.size > MAX_PRIVATE_FILE_BYTES) {
      throw new Error(`${label} is too large`);
    }
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) {
        break;
      }
      offset += count;
    }
    return buffer.subarray(0, offset).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

/** Whether anything has this name, a broken link included. */
export function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** True only when the identity directory is wholly absent (setup precondition). */
export function identityAbsent(root: string): boolean {
  return !exists(identityPaths(root).dir);
}

/**
 * Create the identity exclusively. Never adopts, rotates or replaces; on failure the partial private
 * files stay in place and any later setup refuses because the directory exists.
 */
export function setupIdentity(
  root: string,
  project: string,
  { openssl = 'openssl' }: IdentityOptions = {},
): IdentityPaths & { certPem: string } {
  const paths = identityPaths(root);
  if (!exists(paths.runtime)) {
    mkdirSync(paths.runtime, { mode: 0o700 });
  }
  privateDirectory(paths.runtime, RUNTIME_DIR);
  try {
    mkdirSync(paths.dir, { mode: 0o700 });
  } catch (error) {
    if (codeOf(error) === 'EEXIST') {
      throw new Error(
        'host identity already exists; setup never adopts, rotates or overwrites it',
        { cause: error },
      );
    }
    throw new Error('host identity directory could not be created', {
      cause: error,
    });
  }
  chmodSync(paths.dir, 0o700);
  mkdirSync(paths.trust, { mode: 0o700 });
  chmodSync(paths.trust, 0o700);
  makeCertificate(openssl, project, paths);
  chmodSync(paths.key, 0o600);
  chmodSync(paths.cert, 0o600);
  return validateIdentity(root, project, { key: true });
}

/** One self-signed leaf for the loopback address, valid for a year. */
function makeCertificate(
  openssl: string,
  project: string,
  paths: IdentityPaths,
): void {
  const previous = process.umask(0o077);
  try {
    const result = spawnSync(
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
    if (result.error || result.status !== 0) {
      throw new Error(
        'host certificate generation failed; inspect .offscreen-dev-runtime/host-tls and recover explicitly',
      );
    }
  } finally {
    process.umask(previous);
  }
}

/** The one leaf in the text, made for this project and valid at `now`. */
function readLeaf(
  certPem: string,
  project: string,
  now: number,
): X509Certificate {
  const blocks = certPem.match(/-----BEGIN [A-Z ]+-----/g) ?? [];
  if (blocks.length !== 1 || blocks[0] !== '-----BEGIN CERTIFICATE-----') {
    throw new Error('host certificate must be exactly one PEM leaf');
  }
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(certPem);
  } catch {
    throw new Error('host certificate is malformed');
  }
  if (!isOwnLeaf(cert, project)) {
    throw new Error('host certificate does not match this checkout identity');
  }
  if (now < Date.parse(cert.validFrom) || now > Date.parse(cert.validTo)) {
    throw new Error('host certificate is not currently valid');
  }
  if (!cert.verify(cert.publicKey)) {
    throw new Error('host certificate is not validly self-signed');
  }
  return cert;
}

/** Node leaves the usage out for a certificate that states none, which its types do not say. */
const isForServerAuth = (usage: readonly string[] | undefined): boolean =>
  usage?.includes(SERVER_AUTH_OID) === true;

/** The names, purpose and key type that setup gives this project's certificate. */
function isOwnLeaf(cert: X509Certificate, project: string): boolean {
  const { asymmetricKeyType, asymmetricKeyDetails } = cert.publicKey;
  return (
    cert.subject === `CN=${project}` &&
    cert.issuer === cert.subject &&
    !cert.ca &&
    cert.subjectAltName === 'IP Address:127.0.0.1' &&
    isForServerAuth(cert.keyUsage) &&
    asymmetricKeyType === 'ec' &&
    asymmetricKeyDetails?.namedCurve === 'prime256v1'
  );
}

/**
 * Validate the existing identity. `key: true` (API only) also reads the private key and proves it matches
 * the leaf; Web validation never opens the key.
 */
export function validateIdentity(
  root: string,
  project: string,
  { key = false, now = Date.now() } = {},
): IdentityPaths & { certPem: string } {
  const paths = identityPaths(root);
  privateDirectory(paths.runtime, RUNTIME_DIR);
  privateDirectory(paths.dir, 'host identity directory');
  privateDirectory(paths.trust, 'host trust directory');
  if (readdirSync(paths.trust).length !== 0) {
    throw new Error('host trust directory must be empty');
  }
  const certPem = readPrivateFile(paths.cert, 'host certificate');
  const cert = readLeaf(certPem, project, now);
  if (key) {
    assertKeyOf(cert, readPrivateFile(paths.key, 'host private key'));
  }
  return { ...paths, certPem };
}

function assertKeyOf(cert: X509Certificate, keyPem: string): void {
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(keyPem);
  } catch {
    throw new Error('host private key is malformed');
  }
  if (!cert.checkPrivateKey(privateKey)) {
    throw new Error('host private key does not match the certificate');
  }
}

/** Derived environment entries (never contents) for one admitted child. */
export function derivedEnv(
  root: string,
  role: 'api' | 'web',
): Record<string, string> {
  const paths = identityPaths(root);
  return role === 'api'
    ? {
        DEV_API_TLS_CERT_FILE: paths.cert,
        DEV_API_TLS_KEY_FILE: paths.key,
      }
    : {
        NODE_OPTIONS: '--use-openssl-ca',
        SSL_CERT_FILE: paths.cert,
        SSL_CERT_DIR: paths.trust,
      };
}

/** What one probe found: a status, or the kind of failure. */
type ProbeOutcome =
  | { readonly status: number | undefined }
  | { readonly failure: 'refused' | 'timeout' | 'transport' };

/** Sends one probe and waits at most `ms`; the connection is closed whatever happened. */
function attempt(
  send: SendProbe,
  options: RequestOptions,
  ms: number,
): Promise<ProbeOutcome> {
  return new Promise((resolve) => {
    let probe: ProbeRequest | undefined;
    let answer: ProbeResponse | undefined;
    // Only the first outcome counts: a promise settles once.
    const finish = (outcome: ProbeOutcome) => {
      clearTimeout(timer);
      resolve(outcome);
      answer?.destroy();
      probe?.destroy();
    };
    const timer = setTimeout(() => {
      finish({ failure: 'timeout' });
    }, ms);
    try {
      probe = send(options, (response) => {
        answer = response;
        response.on('error', () => {
          finish({ failure: 'transport' });
        });
        response.on('close', () => {
          finish({ failure: 'transport' });
        });
        response.on('end', () => {
          finish({ status: response.statusCode });
        });
        response.resume();
      });
    } catch {
      finish({ failure: 'transport' });
      return;
    }
    probe.on('error', (error) => {
      finish({
        failure: codeOf(error) === 'ECONNREFUSED' ? 'refused' : 'transport',
      });
    });
    probe.end();
  });
}

/** Whether the probe said ready; false asks for another try, and anything else throws. */
function isReady(outcome: ProbeOutcome): boolean {
  if ('failure' in outcome) {
    if (outcome.failure === 'refused') {
      return false;
    }
    throw new Error('host API readiness failed', { cause: outcome.failure });
  }
  if (outcome.status !== 200 && outcome.status !== 503) {
    throw new Error('host API readiness returned an unexpected status');
  }
  return outcome.status === 200;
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
  sleep = delay,
  deadlineMs = 60000,
  attemptMs = 1000,
  retryMs = 250,
}: ProbeOptions): Promise<void> {
  const start = now();
  const remaining = () => deadlineMs - (now() - start);
  while (remaining() > 0) {
    const outcome = await attempt(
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
      Math.min(attemptMs, remaining()),
    );
    if (isReady(outcome)) {
      return;
    }
    if (remaining() <= retryMs) {
      break;
    }
    await sleep(retryMs);
  }
  throw new Error('host API readiness deadline exceeded');
}
