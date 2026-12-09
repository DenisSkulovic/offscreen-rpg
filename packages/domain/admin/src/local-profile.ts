import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import {
  adminGrantsSchema,
  environmentSchema,
  userIdSchema,
  type AdminGrant,
} from './schemas.js';

/*
 * The private `.env.admin` file of one checkout, written by the local setup
 * command. Server only. Error messages never contain file values.
 */

const MAX_PROFILE_BYTES = 64 * 1024;
const KEYS = [
  'ADMIN_PROJECT',
  'ADMIN_USER_ID',
  'ADMIN_DESIGNATION_ID',
  'ADMIN_EXPIRES_AT',
  'ADMIN_DATABASE_URL',
];
const ADMIN_DATABASE_URL =
  /^postgresql:\/\/game_admin_allowance:[A-Za-z0-9_-]{43}@127\.0\.0\.1:([1-9][0-9]{3,4})\/game$/;

/* The same rules as infra/development/config.mjs, which reads this file for the launcher. */
const DESIGNATION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** What the running API already knows; the file must agree with all of it. */
export type ExpectedLocalAdmin = Readonly<{
  environment: string;
  cookiePrefix: string;
  /** The API's ordinary `DATABASE_URL`. */
  runtimeDatabaseUrl: string;
}>;

export type LocalAdminProfile = Readonly<{
  environment: string;
  userId: string;
  designationId: string;
  expiresAt: string;
  databaseUrl: string;
  /** Enter Control, plus read summary, read Usage and set allowance on oneself. */
  grants: readonly AdminGrant[];
}>;

function refuse(problem: string): never {
  throw new Error(`Local admin profile: ${problem}`);
}

function parseLines(text: string): Map<string, string> {
  if (Buffer.byteLength(text, 'utf8') > MAX_PROFILE_BYTES) {
    refuse('too large');
  }
  if (/[\0\r]/.test(text) || !text.endsWith('\n') || text.endsWith('\n\n')) {
    refuse('must be literal KEY=value lines');
  }
  const values = new Map<string, string>();
  for (const line of text.slice(0, -1).split('\n')) {
    const [, key, value] =
      /^([A-Z][A-Z0-9_]*)=([^\s"'`$#\\]+)$/.exec(line) ?? [];
    if (key === undefined || value === undefined) {
      refuse('must be literal KEY=value lines');
    }
    if (values.has(key)) {
      refuse('repeats a key');
    }
    values.set(key, value);
  }
  if (values.size !== KEYS.length || !KEYS.every((key) => values.has(key))) {
    refuse('must contain exactly the expected keys');
  }
  return values;
}

/** The port of the ordinary database: this checkout's loopback one, as `game_runtime`. */
function runtimeDatabasePort(databaseUrl: string): string {
  const url = URL.canParse(databaseUrl) ? new URL(databaseUrl) : undefined;
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.username !== 'game_runtime' ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/game' ||
    // Query parameters can redirect the driver to another server.
    url.search !== '' ||
    url.hash !== ''
  ) {
    refuse('the API database is not the local game database as game_runtime');
  }
  return url.port;
}

export function parseLocalAdminProfile(
  text: string,
  expected: ExpectedLocalAdmin,
): LocalAdminProfile {
  const values = parseLines(text);
  const value = (key: string) => values.get(key) as string;

  const environment = value('ADMIN_PROJECT');
  if (
    !environmentSchema.safeParse(environment).success ||
    environment !== expected.environment ||
    environment !== expected.cookiePrefix
  ) {
    refuse('belongs to another checkout');
  }
  const userId = value('ADMIN_USER_ID');
  if (!userIdSchema.safeParse(userId).success) {
    refuse('bad user ID');
  }
  const designationId = value('ADMIN_DESIGNATION_ID');
  if (!DESIGNATION_ID.test(designationId)) {
    refuse('bad designation ID');
  }
  const databaseUrl = value('ADMIN_DATABASE_URL');
  const port = ADMIN_DATABASE_URL.exec(databaseUrl)?.[1];
  if (
    port === undefined ||
    port !== runtimeDatabasePort(expected.runtimeDatabaseUrl)
  ) {
    refuse('the admin database URL does not match this checkout');
  }

  const expiresAt = value('ADMIN_EXPIRES_AT');
  const grant = (
    action: AdminGrant['action'],
    resourceUserId: string | null,
  ) => ({
    designationId,
    actorUserId: userId,
    action,
    resourceUserId,
    environment,
    purpose: 'local-development-administration',
    expiresAt,
  });
  const grants = adminGrantsSchema.safeParse([
    grant('control.enter', null),
    grant('account.summary.read', userId),
    grant('account.usage.read', userId),
    grant('account.allowance.set', userId),
  ]);
  // Every other field is already checked, so only the expiry can fail here.
  if (!grants.success) {
    refuse('bad expiry time');
  }

  return Object.freeze({
    environment,
    userId,
    designationId,
    expiresAt,
    databaseUrl,
    grants: Object.freeze(grants.data.map((one) => Object.freeze(one))),
  });
}

/** Reads only a regular file (not a link) owned by this user with mode 0600. */
export function readLocalAdminProfile(
  path: string,
  expected: ExpectedLocalAdmin,
): LocalAdminProfile {
  let file: number;
  try {
    file = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    refuse('must be a readable regular file');
  }
  try {
    const stat = fstatSync(file);
    if (!stat.isFile()) {
      refuse('must be a regular file');
    }
    if (process.getuid && stat.uid !== process.getuid()) {
      refuse('must be owned by this user');
    }
    if ((stat.mode & 0o777) !== 0o600) {
      refuse('must have mode 0600');
    }
    // One spare byte shows that a file is over the limit.
    const buffer = Buffer.alloc(MAX_PROFILE_BYTES + 1);
    let length = 0;
    let count: number;
    do {
      count = readSync(file, buffer, length, buffer.length - length, null);
      length += count;
    } while (count > 0 && length < buffer.length);
    return parseLocalAdminProfile(buffer.toString('utf8', 0, length), expected);
  } finally {
    closeSync(file);
  }
}
