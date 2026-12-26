// Specification tests of the development configuration on real files: what setup creates and never
// replaces, and the files that belong to another checkout or user.
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import { setup, setupHost } from '../config/host.ts';
import { readRole } from '../config/role.ts';
import { identityPaths } from '../host-identity.ts';
import {
  ROLES,
  checkout,
  dbOnly,
  options,
  read,
  write,
} from './config.fixture.ts';

const FILES = ROLES.map((role) => `.env.${role}`);

const contents = (root: string) => FILES.map((name) => read(root, name));

test('DEV-7 DEV-34 setup writes five private files and a host identity', () => {
  const root = checkout();
  setupHost(root, options());
  for (const name of FILES) {
    assert.equal(statSync(join(root, name)).mode & 0o777, 0o600, name);
  }
  assert.ok(existsSync(identityPaths(root).cert));
  assert.deepEqual(
    readdirSync(root).sort(),
    [...FILES, '.offscreen-dev-runtime'].sort(),
  );
});

test('DEV-7 setup refuses to overwrite existing files', () => {
  const root = dbOnly();
  const before = contents(root);
  assert.throws(() => setup(root, options()), /already exists/);
  assert.throws(() => setupHost(root, options()), /already exists/);
  assert.deepEqual(contents(root), before);
});

test('DEV-7 setup refuses to adopt a host identity, and writes nothing', () => {
  const partial = checkout();
  setupHost(partial, options());
  for (const name of FILES) {
    rmSync(join(partial, name));
  }
  assert.throws(
    () => setupHost(partial, options('3200', '3201', '15500')),
    /already exists/,
  );
  assert.deepEqual(readdirSync(partial), ['.offscreen-dev-runtime']);
});

test('DEV-35 a configuration copied from another checkout is refused', () => {
  const root = dbOnly();
  const copy = checkout();
  for (const name of FILES) {
    write(copy, name, read(root, name));
  }
  assert.throws(() => readRole(copy, 'web'), /another checkout/);
});

test('DEV-35 a role file others can read is refused', () => {
  const root = dbOnly();
  chmodSync(join(root, '.env.web'), 0o644);
  assert.throws(() => readRole(root, 'web'), /group or others/);
});

test('DEV-35 a role file that is a symbolic link is refused', () => {
  const root = dbOnly();
  rmSync(join(root, '.env.web'));
  symlinkSync(join(dbOnly(), '.env.web'), join(root, '.env.web'));
  assert.throws(() => readRole(root, 'web'), /regular file/);
});
