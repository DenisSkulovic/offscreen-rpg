import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import {
  observabilityIdentityAbsent,
  observabilityPaths,
  readMetricsPassword,
  setupObservabilityIdentity,
  validateObservabilityIdentity,
  validateObservabilityStructure,
} from './observability-identity.mjs';

const PROJECT = 'offscreen-aaaaaaaaaaaaaaaa';
const roots = [];
function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-obs-identity-'));
  roots.push(root);
  return root;
}
after(() =>
  roots.forEach((root) => rmSync(root, { recursive: true, force: true })),
);

function identity(project = PROJECT) {
  const root = checkout();
  setupObservabilityIdentity(root, project);
  return { root, paths: observabilityPaths(root) };
}

const validate = (root, options) =>
  validateObservabilityIdentity(root, PROJECT, options);

/** Replace one leaf with a deliberately wrong one, keeping private modes. */
function reissue(paths, role, { subject, extensions, issuer }) {
  const ca = issuer ?? paths;
  const key = paths[`${role}Key`];
  const cert = paths[`${role}Cert`];
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'ec', '-nodes', '-days', '30'],
      ...['-pkeyopt', 'ec_paramgen_curve:P-256'],
      ...['-CA', ca.caCert, '-CAkey', ca.caKey],
      ...['-subj', `/CN=${subject ?? `${PROJECT}-${role}`}`],
      ...extensions.flatMap((extension) => ['-addext', extension]),
      ...['-keyout', key, '-out', cert],
    ],
    { stdio: 'ignore' },
  );
  chmodSync(key, 0o600);
  chmodSync(cert, 0o600);
}

const BASE = [
  'basicConstraints=critical,CA:false',
  'keyUsage=critical,digitalSignature',
];
const SERVER = [
  ...BASE,
  'extendedKeyUsage=serverAuth',
  'subjectAltName=IP:127.0.0.1',
];

test('setup creates an exclusive private identity and returns no secrets', () => {
  const root = checkout();
  assert.equal(observabilityIdentityAbsent(root), true);
  const result = setupObservabilityIdentity(root, PROJECT);
  const paths = observabilityPaths(root);
  assert.deepEqual(result, {
    uid: process.getuid(),
    gid: process.getgid(),
    paths,
  });
  assert.deepEqual(readdirSync(paths.dir).sort(), [
    'ca.crt',
    'ca.key',
    'client.crt',
    'client.key',
    'grafana-metrics-password',
    'lock',
    'server.crt',
    'server.key',
  ]);
  assert.equal(statSync(paths.dir).mode & 0o7777, 0o700);
  for (const name of readdirSync(paths.dir))
    assert.equal(
      statSync(join(paths.dir, name)).mode & 0o7777,
      name === 'grafana-metrics-password' ? 0o640 : 0o600,
      name,
    );
  assert.match(readMetricsPassword(root), /^[A-Za-z0-9_-]{43}$/);
  const serials = [paths.caCert, paths.serverCert, paths.clientCert].map(
    (path) => new X509Certificate(readFileSync(path)).serialNumber,
  );
  assert.equal(new Set(serials).size, 3);
  assert.equal(observabilityIdentityAbsent(root), false);
  assert.deepEqual(validate(root), result);
  const before = readFileSync(paths.caCert, 'utf8');
  assert.throws(
    () => setupObservabilityIdentity(root, PROJECT),
    /already exists/,
  );
  assert.equal(readFileSync(paths.caCert, 'utf8'), before);
});

test('wrong project and invalid project names are refused', () => {
  const { root } = identity();
  assert.throws(
    () => validateObservabilityIdentity(root, 'offscreen-bbbbbbbbbbbbbbbb'),
    /does not match this checkout/,
  );
  const fresh = checkout();
  assert.throws(
    () => setupObservabilityIdentity(fresh, 'a/O=other'),
    /project name is invalid/,
  );
  assert.equal(observabilityIdentityAbsent(fresh), true);
});

test('foreign CA, foreign leaf and mismatched keys are refused', () => {
  const other = identity();
  const foreignCa = identity();
  copyFileSync(other.paths.caCert, foreignCa.paths.caCert);
  copyFileSync(other.paths.caKey, foreignCa.paths.caKey);
  assert.throws(
    () => validate(foreignCa.root),
    /not signed by the checkout CA/,
  );

  const foreignLeaf = identity();
  reissue(foreignLeaf.paths, 'server', {
    extensions: SERVER,
    issuer: other.paths,
  });
  assert.throws(
    () => validate(foreignLeaf.root),
    /not signed by the checkout CA/,
  );

  for (const role of ['ca', 'server', 'client']) {
    const { root, paths } = identity();
    copyFileSync(other.paths[`${role}Key`], paths[`${role}Key`]);
    assert.throws(() => validate(root), /does not match its certificate/);
  }
});

test('wrong purpose, key use, SAN, CA flag and subject are refused', () => {
  const cases = [
    ['server', { extensions: [...BASE, 'extendedKeyUsage=clientAuth'] }],
    ['client', { extensions: [...BASE, 'extendedKeyUsage=serverAuth'] }],
    [
      'client',
      { extensions: [...BASE, 'extendedKeyUsage=clientAuth,serverAuth'] },
    ],
    [
      'server',
      {
        extensions: [
          ...BASE,
          'extendedKeyUsage=serverAuth',
          'subjectAltName=IP:127.0.0.1,DNS:localhost',
        ],
      },
    ],
    ['server', { extensions: [...BASE, 'extendedKeyUsage=serverAuth'] }],
    [
      'server',
      {
        extensions: [
          'basicConstraints=critical,CA:false',
          'keyUsage=critical,digitalSignature,keyAgreement',
          ...SERVER.slice(2),
        ],
      },
    ],
    [
      'server',
      {
        extensions: ['basicConstraints=critical,CA:true', ...SERVER.slice(1)],
      },
    ],
    ['server', { extensions: SERVER, subject: `${PROJECT}-client` }],
  ];
  for (const [role, change] of cases) {
    const { root, paths } = identity();
    reissue(paths, role, change);
    assert.throws(
      () => validate(root),
      /does not match this checkout/,
      JSON.stringify(change),
    );
  }
});

test('time outside validity fails activation but not structure', () => {
  const { root } = identity();
  const day = 86400000;
  for (const now of [Date.now() - day, Date.now() + 366 * day])
    assert.throws(() => validate(root, { now }), /not currently valid/);
  assert.ok(validateObservabilityStructure(root));
});

test('extra PEM content, unsafe modes and symlinks are refused', () => {
  const doubled = identity();
  const pem = readFileSync(doubled.paths.serverCert, 'utf8');
  writeFileSync(doubled.paths.serverCert, pem + pem);
  assert.throws(() => validate(doubled.root), /exactly one PEM/);

  for (const name of [
    'caKey',
    'caCert',
    'serverKey',
    'serverCert',
    'clientKey',
    'clientCert',
    'metricsPassword',
    'lock',
  ]) {
    const loose = identity();
    chmodSync(loose.paths[name], 0o644);
    assert.throws(() => validate(loose.root), /mode|group or others/, name);

    const linked = identity();
    renameSync(linked.paths[name], `${linked.paths[name]}.real`);
    symlinkSync(`${linked.paths[name]}.real`, linked.paths[name]);
    assert.throws(() => validate(linked.root), /regular file/, name);
  }

  const open = identity();
  chmodSync(open.paths.dir, 0o750);
  assert.throws(() => validateObservabilityStructure(open.root), /mode 0700/);

  const moved = identity();
  renameSync(moved.paths.dir, `${moved.paths.dir}.real`);
  symlinkSync(`${moved.paths.dir}.real`, moved.paths.dir);
  assert.throws(
    () => validateObservabilityStructure(moved.root),
    /real directory/,
  );
});

test('metrics password requires group mode and exact grammar', () => {
  const { root, paths } = identity();
  chmodSync(paths.metricsPassword, 0o600);
  assert.throws(() => readMetricsPassword(root), /mode 0640/);
  chmodSync(paths.metricsPassword, 0o640);
  const valid = 'a'.repeat(43);
  for (const bad of [
    '',
    'a'.repeat(42),
    'a'.repeat(44),
    `${valid}\n`,
    `${'a'.repeat(42)}=`,
    `${'a'.repeat(42)}\n`,
  ]) {
    writeFileSync(paths.metricsPassword, bad);
    assert.throws(() => validate(root), /password is malformed/);
  }
  writeFileSync(paths.metricsPassword, valid);
  assert.equal(readMetricsPassword(root), valid);
});

test('structure survives missing activation material but requires the lock', () => {
  const { root, paths } = identity();
  unlinkSync(paths.caKey);
  unlinkSync(paths.clientKey);
  writeFileSync(paths.metricsPassword, 'broken');
  assert.deepEqual(validateObservabilityStructure(root).paths, paths);
  assert.throws(() => validate(root), /readable regular file/);
  unlinkSync(paths.lock);
  assert.throws(() => validateObservabilityStructure(root), /lock is missing/);
});

test('partial generation stays private and is never reused', () => {
  const root = checkout();
  const stub = join(root, 'openssl-stub');
  writeFileSync(
    stub,
    '#!/bin/sh\ncase "$*" in *-server*) exit 1 ;; esac\nexec openssl "$@"\n',
    { mode: 0o700 },
  );
  assert.throws(
    () => setupObservabilityIdentity(root, PROJECT, { openssl: stub }),
    /generation failed/,
  );
  const paths = observabilityPaths(root);
  assert.deepEqual(readdirSync(paths.dir).sort(), ['ca.crt', 'ca.key', 'lock']);
  assert.equal(statSync(paths.caKey).mode & 0o7777, 0o600);
  assert.throws(() => validate(root), /readable regular file/);
  assert.throws(
    () => setupObservabilityIdentity(root, PROJECT),
    /already exists/,
  );
});
