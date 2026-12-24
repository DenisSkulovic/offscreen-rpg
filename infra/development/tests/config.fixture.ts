// Shared by the config-*.test.ts and config-*.integration.ts files: disposable checkouts, in memory
// where the test file replaces `node:fs`, otherwise on disk and removed after each file.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import {
  adminDatabaseUrl,
  createAdminProfile,
} from '../config/admin-profile.ts';
import { SENTINEL, emit } from '../config/emit.ts';
import { setup } from '../config/host.ts';
import type { HostOptions } from '../config/host.ts';
import { setupPlay } from '../config/play.ts';
import { setupService } from '../config/services.ts';

export const ROLES = ['compose', 'postgres', 'api', 'migrate', 'web'] as const;

const roots: string[] = [];

export function checkout(): string {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-dev-config-'));
  roots.push(root);
  return root;
}

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

export const options = (
  webPort = '3100',
  apiPort = '3101',
  postgresPort = '15432',
): HostOptions => ({
  context: 'desktop-linux',
  webPort,
  apiPort,
  postgresPort,
});

export const read = (root: string, name: string): string =>
  readFileSync(join(root, name), 'utf8');

export const write = (root: string, name: string, text: string): void => {
  writeFileSync(join(root, name), text, { mode: 0o600 });
};

/** A checkout with its base role files, without a host certificate. */
export function dbOnly(web = '3100', api = '3101', pg = '15432'): string {
  const dir = checkout();
  setup(dir, options(web, api, pg));
  return dir;
}

/** A checkout prepared for story play: its three services and `.env.play`. */
export function playCheckout(): string {
  const dir = dbOnly('4100', '4101', '15450');
  setupService(dir, 'redis', '16479');
  setupService(dir, 'temporal', '17433', '18433');
  setupService(dir, 'objects', '18533');
  setupPlay(dir, '19533');
  return dir;
}

export const ADMIN_USER = 'k3Jd9QmZ2xLr7TnB4vWc8HsY1pFa6GeU';

export const ADMIN_EXPIRY = '2026-12-15T10:00:00.000Z';

export const ADMIN_PASSWORD = 'p'.repeat(43);

/** A checkout with an active Admin profile. */
export function configuredAdmin(): string {
  const dir = dbOnly('4300', '4301', '15461');
  createAdminProfile(dir, {
    userId: ADMIN_USER,
    designationId: '5a0f7c1e-2b3d-4c5e-8f90-1a2b3c4d5e6f',
    expiresAt: ADMIN_EXPIRY,
    databaseUrl: adminDatabaseUrl(dir, ADMIN_PASSWORD),
  });
  return dir;
}

/** One value of the Admin profile that both its readers must refuse. */
export const BAD_ADMIN_LINES = [
  ['ADMIN_PROJECT', `offscreen-${'0'.repeat(16)}`],
  ['ADMIN_USER_ID', 'a$b'],
  ['ADMIN_USER_ID', 'u'.repeat(257)],
  ['ADMIN_DESIGNATION_ID', '5A0F7C1E-2B3D-4C5E-8F90-1A2B3C4D5E6F'],
  ['ADMIN_EXPIRES_AT', '2026-02-30T10:00:00Z'],
  ['ADMIN_EXPIRES_AT', '2026-12-15T10:00:00+02:00'],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_runtime:${ADMIN_PASSWORD}@127.0.0.1:15461/game`,
  ],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_admin_allowance:${ADMIN_PASSWORD}@127.0.0.1:15462/game`,
  ],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_admin_allowance:${ADMIN_PASSWORD}@127.0.0.1:15461/game?host=elsewhere`,
  ],
] as const;

/** Replaces one line of the Admin profile, written over `.env.admin`. */
export function withAdminLine(dir: string, key: string, value: string): void {
  write(
    dir,
    '.env.admin',
    read(dir, '.env.admin').replace(
      new RegExp(`^${key}=.*$`, 'm'),
      () => `${key}=${value}`,
    ),
  );
}

/** The `KEY=value` entries of an emitted role. */
export function lines(dir: string, role: string): string[] {
  const parts = emit(dir, role).split('\0');
  parts.pop();
  assert.equal(parts.pop(), SENTINEL);
  return parts;
}

export const emitEnv = (dir: string, role: string): Record<string, string> =>
  Object.fromEntries(
    lines(dir, role).map((entry) => {
      const index = entry.indexOf('=');
      return [entry.slice(0, index), entry.slice(index + 1)];
    }),
  );
