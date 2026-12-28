// Checkout-local native host identity: one self-signed loopback certificate for the development API,
// its renewal once expired, and derived emission paths. Node built-ins and the system `openssl` only; knows
// nothing about Docker, frameworks or product code. Error messages never carry file contents, OpenSSL output or caller input.
import { X509Certificate, createPrivateKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import {
  exists,
  privateDirectory,
  readPrivateFile,
} from './config/private-files.ts';
import { codeOf } from './errors.ts';

export const RUNTIME_DIR = '.offscreen-dev-runtime';
const IDENTITY_DIR = 'host-tls';
const SERVER_AUTH_OID = '1.3.6.1.5.5.7.3.1';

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
  readonly now?: number;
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

/** True only when the identity directory is wholly absent (setup precondition). */
export function identityAbsent(root: string): boolean {
  return !exists(identityPaths(root).dir);
}

/**
 * Create the identity exclusively. Never adopts or replaces (see renewIdentity); on failure the partial
 * private files stay in place and any later setup refuses because the directory exists.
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

/** The one leaf in the text, made for this project and signed by itself, whatever its dates. */
function readOwnLeaf(certPem: string, project: string): X509Certificate {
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
  if (!cert.verify(cert.publicKey)) {
    throw new Error('host certificate is not validly self-signed');
  }
  return cert;
}

const hasExpired = (cert: X509Certificate, now: number): boolean =>
  now > Date.parse(cert.validTo);

function assertStarted(cert: X509Certificate, now: number): void {
  if (now < Date.parse(cert.validFrom)) {
    throw new Error(
      "the API's certificate is not valid yet; check this computer's clock",
    );
  }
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

/** The folder that Web trusts beside the certificate holds nothing. */
function assertEmptyTrust({ trust }: IdentityPaths): void {
  privateDirectory(trust, 'host trust directory');
  if (readdirSync(trust).length !== 0) {
    throw new Error('host trust directory must be empty');
  }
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
  assertEmptyTrust(paths);
  const certPem = readPrivateFile(paths.cert, 'host certificate');
  const cert = readOwnLeaf(certPem, project);
  assertStarted(cert, now);
  if (hasExpired(cert, now)) {
    throw new Error(
      "the API's certificate has expired; run: bash scripts/dev.sh host-identity, then start pnpm dev again",
    );
  }
  if (key) {
    assertKeyOf(cert, readPrivateFile(paths.key, 'host private key'));
  }
  return { ...paths, certPem };
}

function readKey(keyPem: string): KeyObject {
  try {
    return createPrivateKey(keyPem);
  } catch {
    throw new Error('host private key is malformed');
  }
}

/**
 * Replace the certificate and key of an identity of this project whose certificate has expired. Anything
 * else is refused and left as it is. The key is put in place first: a run that stops between the two
 * leaves an expired certificate, which the next run replaces.
 */
export function renewIdentity(
  root: string,
  project: string,
  { openssl = 'openssl', now = Date.now() }: IdentityOptions = {},
): void {
  const paths = identityPaths(root);
  privateDirectory(paths.runtime, RUNTIME_DIR);
  privateDirectory(paths.dir, 'host identity directory');
  assertEmptyTrust(paths);
  const cert = readOwnLeaf(
    readPrivateFile(paths.cert, 'host certificate'),
    project,
  );
  assertStarted(cert, now);
  if (!hasExpired(cert, now)) {
    throw new Error(
      'host identity already exists and its certificate has not expired; it is kept',
    );
  }
  // Not compared with the certificate: a renewal that stopped half way left a newer one.
  readKey(readPrivateFile(paths.key, 'host private key'));
  const made = mkdtempSync(join(paths.runtime, 'host-tls-new-'));
  try {
    const next = {
      ...paths,
      cert: join(made, 'cert.pem'),
      key: join(made, 'key.pem'),
    };
    makeCertificate(openssl, project, next);
    chmodSync(next.key, 0o600);
    chmodSync(next.cert, 0o600);
    renameSync(next.key, paths.key);
    renameSync(next.cert, paths.cert);
  } finally {
    rmSync(made, { recursive: true, force: true });
  }
}

function assertKeyOf(cert: X509Certificate, keyPem: string): void {
  if (!cert.checkPrivateKey(readKey(keyPem))) {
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
