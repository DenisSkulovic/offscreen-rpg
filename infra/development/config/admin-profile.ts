// The local Admin profile.
import { join } from 'node:path';
import { linkSync, lstatSync, renameSync, unlinkSync } from 'node:fs';
import { readPrivateNamed, serialize } from './key-value-files.ts';
import { chmodAdvice, exists, writeExclusive } from './private-files.ts';
import { projectName, readCompose, uri } from './checkout.ts';
import { SECRET, secret } from './values.ts';

/**
 * Local Admin access (`pnpm dev:admin`). Only the active file makes the API start with Admin. The API
 * reads the same file with packages/domain/admin/src/local-setup/local-profile.rules.ts, so the two must accept the same
 * keys and formats.
 */
const ADMIN_FILES = {
  active: '.env.admin',
  disabled: '.env.admin.disabled',
} as const;

type AdminState = keyof typeof ADMIN_FILES;

export interface AdminProfile {
  readonly userId: string;
  readonly designationId: string;
  readonly expiresAt: string;
  readonly databaseUrl: string;
}

export const ADMIN_DATABASE_ROLE = 'game_admin_allowance';

const ADMIN_KEYS = [
  'ADMIN_PROJECT',
  'ADMIN_USER_ID',
  'ADMIN_DESIGNATION_ID',
  'ADMIN_EXPIRES_AT',
  'ADMIN_DATABASE_URL',
] as const;

const LOWERCASE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const UTC_INSTANT =
  /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]+)?Z$/;

/** Which Admin profile file this checkout has: 'active', 'disabled' or neither (undefined). */
export function findAdminProfile(root: string): AdminState | undefined {
  const found = (['active', 'disabled'] as const).filter((state) =>
    exists(join(root, ADMIN_FILES[state])),
  );
  if (found.length > 1) {
    throw new Error(
      `${ADMIN_FILES.active} and ${ADMIN_FILES.disabled} both exist; keep only the right one`,
    );
  }
  return found[0];
}

export function adminDatabaseUrl(root: string, password: string): string {
  return uri(ADMIN_DATABASE_ROLE, password, readCompose(root).pg);
}

/** The user ID is written as it is, never escaped, so unusual characters are refused. */
export function assertAdminUserId(userId: string): void {
  if (
    !/^[^\s"'`$#\\\p{Cc}]+$/u.test(userId) ||
    Buffer.byteLength(userId, 'utf8') > 256
  ) {
    throw new Error('this user ID cannot be written to the Admin profile');
  }
}

function isUtcInstant(value: string): boolean {
  const date = UTC_INSTANT.exec(value)?.[1];
  if (date === undefined) {
    return false;
  }
  const midnight = new Date(`${date}T00:00:00Z`);
  // Rejects days that do not exist, such as 30 February.
  return (
    !Number.isNaN(midnight.getTime()) && midnight.toISOString().startsWith(date)
  );
}

/** Read and fully check one Admin profile file. Error messages carry no values. */
export function readAdminProfile(
  root: string,
  state: AdminState,
): AdminProfile {
  const name = ADMIN_FILES[state];
  const compose = readCompose(root);
  const values = readPrivateNamed(root, name, ADMIN_KEYS);
  if ((lstatSync(join(root, name)).mode & 0o777) !== 0o600) {
    throw new Error(
      `${name} must have mode 0600; ${chmodAdvice(join(root, name), '600')}`,
    );
  }
  if (values.ADMIN_PROJECT !== compose.values.COMPOSE_PROJECT_NAME) {
    throw new Error(`${name} belongs to another checkout`);
  }
  assertAdminUserId(values.ADMIN_USER_ID);
  if (!LOWERCASE_UUID.test(values.ADMIN_DESIGNATION_ID)) {
    throw new Error(`${name}: ADMIN_DESIGNATION_ID is malformed`);
  }
  if (!isUtcInstant(values.ADMIN_EXPIRES_AT)) {
    throw new Error(`${name}: ADMIN_EXPIRES_AT is malformed`);
  }
  const password = values.ADMIN_DATABASE_URL.split(/[:@]/)[2] ?? '';
  if (
    !SECRET.test(password) ||
    values.ADMIN_DATABASE_URL !== adminDatabaseUrl(root, password)
  ) {
    throw new Error(`${name}: ADMIN_DATABASE_URL does not match this checkout`);
  }
  return {
    userId: values.ADMIN_USER_ID,
    designationId: values.ADMIN_DESIGNATION_ID,
    expiresAt: values.ADMIN_EXPIRES_AT,
    databaseUrl: values.ADMIN_DATABASE_URL,
  };
}

/** Writes the whole profile to a new private file next to the real ones. */
function writeTemporaryAdminProfile(
  root: string,
  profile: AdminProfile,
): string {
  const path = join(root, `${ADMIN_FILES.active}.${secret()}.tmp`);
  writeExclusive(
    path,
    serialize({
      ADMIN_PROJECT: projectName(root),
      ADMIN_USER_ID: profile.userId,
      ADMIN_DESIGNATION_ID: profile.designationId,
      ADMIN_EXPIRES_AT: profile.expiresAt,
      ADMIN_DATABASE_URL: profile.databaseUrl,
    }),
    0o600,
  );
  return path;
}

/** First activation: refuses if an active profile appeared in the meantime. */
export function createAdminProfile(root: string, profile: AdminProfile): void {
  const temporary = writeTemporaryAdminProfile(root, profile);
  try {
    linkSync(temporary, join(root, ADMIN_FILES.active));
  } finally {
    unlinkSync(temporary);
  }
}

/** Renewal: the caller has already checked that the existing file is the same user's. */
export function replaceAdminProfile(
  root: string,
  state: AdminState,
  profile: AdminProfile,
): void {
  renameSync(
    writeTemporaryAdminProfile(root, profile),
    join(root, ADMIN_FILES[state]),
  );
}

/** Enable or disable by renaming, without ever overwriting the destination. */
export function moveAdminProfile(
  root: string,
  from: AdminState,
  to: AdminState,
): void {
  linkSync(join(root, ADMIN_FILES[from]), join(root, ADMIN_FILES[to]));
  unlinkSync(join(root, ADMIN_FILES[from]));
}
