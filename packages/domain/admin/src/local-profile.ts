import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { z } from 'zod';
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

/* The same rules as infra/development/config.mjs, which reads this file for the launcher. */
const profileSchema = z.strictObject({
  ADMIN_PROJECT: environmentSchema,
  ADMIN_USER_ID: userIdSchema,
  // The launcher refuses the nil and max UUIDs, which `z.uuid()` accepts.
  ADMIN_DESIGNATION_ID: z
    .string()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    ),
  ADMIN_EXPIRES_AT: z.iso.datetime(),
  ADMIN_DATABASE_URL: z.string(),
});

const OTHER_CHECKOUT = 'belongs to another checkout';
const OTHER_DATABASE = 'the admin database URL does not match this checkout';
/** Fixed text for each field; a refusal never shows a file value. */
const PROBLEMS = new Map([
  ['ADMIN_PROJECT', OTHER_CHECKOUT],
  ['ADMIN_USER_ID', 'bad user ID'],
  ['ADMIN_DESIGNATION_ID', 'bad designation ID'],
  ['ADMIN_EXPIRES_AT', 'bad expiry time'],
  ['ADMIN_DATABASE_URL', OTHER_DATABASE],
]);

/** What the running API already knows; the file must agree with all of it. */
type ExpectedLocalAdmin = Readonly<{
  environment: string;
  cookiePrefix: string;
  /** The API's ordinary `DATABASE_URL`. */
  runtimeDatabaseUrl: string;
}>;

type LocalAdminProfile = Readonly<{
  environment: string;
  userId: string;
  designationId: string;
  expiresAt: string;
  databaseUrl: string;
  /** Enter Control, read one's own summary, every account's Usage and allowance, and freeze. */
  grants: readonly AdminGrant[];
}>;

function refuse(problem: string): never {
  throw new Error(`Local admin profile: ${problem}`);
}

/** Literal `KEY=value` lines, each key once; no quoting, expansion or comments. */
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
  return values;
}

/** Exactly the five keys, each well formed. */
function checkFields(values: Map<string, string>) {
  const profile = profileSchema.safeParse(Object.fromEntries(values));
  if (profile.success) {
    return profile.data;
  }
  // An extra or missing key has no value of its own to blame.
  const key = String(profile.error.issues[0]?.path[0]);
  const problem = values.has(key) ? PROBLEMS.get(key) : undefined;
  return refuse(problem ?? 'must contain exactly the expected keys');
}

/**
 * The port of a URL to this checkout's loopback `game` database as `username`, or
 * undefined. Query parameters and fragments are refused: they can redirect the driver.
 */
function localGamePort(value: string, username: string) {
  const url = URL.parse(value);
  const matches =
    url !== null &&
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
    url.username === username &&
    url.hostname === '127.0.0.1' &&
    url.port !== '' &&
    url.pathname === '/game' &&
    url.search === '' &&
    url.hash === '';
  return matches ? url.port : undefined;
}

/** The Admin login's URL exactly as setup writes it, on the ordinary login's port. */
function checkAdminDatabaseUrl(value: string, runtimeDatabaseUrl: string) {
  const runtimePort = localGamePort(runtimeDatabaseUrl, 'game_runtime');
  if (runtimePort === undefined) {
    refuse('the API database is not the local game database as game_runtime');
  }
  const url = URL.parse(value);
  if (
    localGamePort(value, 'game_admin_allowance') !== runtimePort ||
    url?.protocol !== 'postgresql:' ||
    // Setup writes a 43-character base64url password and nothing that needs escaping.
    !/^[A-Za-z0-9_-]{43}$/.test(url.password) ||
    url.href !== value
  ) {
    refuse(OTHER_DATABASE);
  }
}

export function parseLocalAdminProfile(
  text: string,
  expected: ExpectedLocalAdmin,
): LocalAdminProfile {
  const {
    ADMIN_PROJECT: environment,
    ADMIN_USER_ID: userId,
    ADMIN_DESIGNATION_ID: designationId,
    ADMIN_EXPIRES_AT: expiresAt,
    ADMIN_DATABASE_URL: databaseUrl,
  } = checkFields(parseLines(text));
  if (
    environment !== expected.environment ||
    environment !== expected.cookiePrefix
  ) {
    refuse(OTHER_CHECKOUT);
  }
  checkAdminDatabaseUrl(databaseUrl, expected.runtimeDatabaseUrl);

  const grant = (
    action: AdminGrant['action'],
    resourceUserId: string | null,
  ): AdminGrant => ({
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
    // Every account of this checkout, and the platform's freeze.
    grant('account.usage.read', null),
    grant('account.allowance.set', null),
    grant('platform.freeze.set', null),
  ]);
  // Every field is already checked; this only keeps Zod's text out of the error.
  if (!grants.success) {
    refuse('bad grants');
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
