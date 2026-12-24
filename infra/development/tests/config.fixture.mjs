// Shared by the config-*.integration.mjs tests: disposable checkouts, removed after each file.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from '../config/host.mjs';
import { SENTINEL, emit } from '../config/emit.mjs';

export const ROLES = ['compose', 'postgres', 'api', 'migrate', 'web'];

export const roots = [];

export function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-dev-config-'));
  roots.push(root);
  return root;
}

after(() =>
  roots.forEach((root) => rmSync(root, { recursive: true, force: true })),
);

export const options = (
  webPort = '3100',
  apiPort = '3101',
  postgresPort = '15432',
) => ({
  context: 'desktop-linux',
  webPort,
  apiPort,
  postgresPort,
});

export const write = (root, name, text) =>
  writeFileSync(join(root, name), text, { mode: 0o600 });

export function dbOnly(web = '3100', api = '3101', pg = '15432') {
  const dir = checkout();
  setup(dir, options(web, api, pg));
  return dir;
}

export function lines(dir, role) {
  const parts = emit(dir, role).split('\0');
  parts.pop();
  assert.equal(parts.pop(), SENTINEL);
  return parts;
}

export function emitEnv(dir, role) {
  const parts = emit(dir, role).split('\0');
  parts.pop();
  assert.equal(parts.pop(), SENTINEL);
  return Object.fromEntries(
    parts.map((entry) => {
      const index = entry.indexOf('=');
      return [entry.slice(0, index), entry.slice(index + 1)];
    }),
  );
}
