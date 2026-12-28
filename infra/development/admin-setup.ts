// `pnpm dev:admin setup <email> | disable`: turns local account administration on or off for one
// already signed-up user of this checkout. Setup creates the narrow `game_admin_allowance` database
// login once (grants: admin-allowance-grants.sql) and writes the private `.env.admin`; running it again
// applies the grant file to that login again and renews the expiry. It never changes funding, and it
// never adopts or recreates a role.
// scripts/dev-actions.sh checks that the database is this checkout's own before running `setup`.
import { randomBytes, randomUUID } from 'node:crypto';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  LocalSetupDatabase,
  ROLE,
  SEE_README,
} from './admin-setup-database.ts';
import type { SetupDatabase } from './admin-setup-database.ts';
import {
  adminDatabaseUrl,
  assertAdminUserId,
  createAdminProfile,
  findAdminProfile,
  moveAdminProfile,
  readAdminProfile,
  replaceAdminProfile,
} from './config/admin-profile.ts';
import { codeOf, messageOf } from './errors.ts';

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/** Creates or renews this checkout's Admin profile. `database` is a `LocalSetupDatabase`. */
export async function setupAdmin(
  root: string,
  email: string,
  database: SetupDatabase,
  now = new Date(),
): Promise<{ renewed: boolean; expiresAt: string }> {
  const state = findAdminProfile(root);
  const profile =
    state === undefined ? undefined : readAdminProfile(root, state);

  await database.checkMigrated();
  const userId = await database.findUserIdByEmail(email);
  if (!userId) {
    throw new Error('no signed-up user has that email; sign up first');
  }
  assertAdminUserId(userId);
  const expiresAt = new Date(now.getTime() + LIFETIME_MS).toISOString();
  const roleExists = await database.adminRoleExists();

  if (state !== undefined && profile !== undefined) {
    if (profile.userId !== userId) {
      throw new Error(
        `the existing Admin profile belongs to another user; nothing was changed; ${SEE_README}`,
      );
    }
    if (!roleExists) {
      throw new Error(
        `the Admin profile exists but the ${ROLE} database role does not; ${SEE_README}`,
      );
    }
    await database.applyAdminGrants();
    await database.checkAdminLogin(profile.databaseUrl);
    // Same user, designation and password; only the expiry moves.
    replaceAdminProfile(root, state, { ...profile, expiresAt });
    if (state === 'disabled') {
      moveAdminProfile(root, 'disabled', 'active');
    }
    return { renewed: true, expiresAt };
  }

  if (roleExists) {
    throw new Error(
      `the ${ROLE} database role exists but this checkout has no Admin profile for it; ${SEE_README}`,
    );
  }
  const password = randomBytes(32).toString('base64url');
  const databaseUrl = adminDatabaseUrl(root, password);
  await database.createAdminRole(password);
  await database.checkAdminLogin(databaseUrl);
  createAdminProfile(root, {
    userId,
    designationId: randomUUID(),
    expiresAt,
    databaseUrl,
  });
  return { renewed: false, expiresAt };
}

/** Keeps the profile under another name; the database role and all data stay. */
export function disableAdmin(root: string): void {
  const state = findAdminProfile(root);
  if (!state) {
    throw new Error('local Admin access was never set up here');
  }
  readAdminProfile(root, state);
  if (state === 'active') {
    moveAdminProfile(root, 'active', 'disabled');
  }
}

/**
 * Database errors can carry SQL, bound values and the email, so only the step and the
 * error code are shown. Our own messages have neither a code nor a cause.
 */
export function safeMessage(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = readCode(error);
  if (code === undefined && cause === undefined) {
    return messageOf(error);
  }
  return `a database, file or process step failed (${typeof code === 'string' && /^\w{1,32}$/.test(code) ? code : 'no code'})`;
}

/** The error's code, or its cause's. Where db says `NO_CONNECTION`, the reason's own code says why. */
function readCode(error: unknown): unknown {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = codeOf(error) ?? codeOf(cause);
  if (code !== 'NO_CONNECTION') {
    return code;
  }
  const none = codeOf(error) === code ? error : cause;
  return codeOf(none instanceof Error ? none.cause : undefined) ?? code;
}

const invoked =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const root = process.cwd();
  const [command, email, ...rest] = process.argv.slice(2);
  try {
    if (command === 'setup' && email !== undefined && rest.length === 0) {
      const { renewed, expiresAt } = await setupAdmin(
        root,
        email,
        new LocalSetupDatabase(root),
      );
      console.log(
        `Local Admin access ${renewed ? 'renewed' : 'set up'} until ${expiresAt}. Restart \`pnpm dev\` to use it.`,
      );
    } else if (command === 'disable' && email === undefined) {
      disableAdmin(root);
      console.log(
        'Local Admin access disabled. An API that is already running keeps it until you restart it.',
      );
    } else {
      throw new Error('usage: admin-setup.ts setup <email> | disable');
    }
  } catch (error) {
    console.error(`dev admin: ${safeMessage(error)}`);
    process.exit(1);
  }
}
