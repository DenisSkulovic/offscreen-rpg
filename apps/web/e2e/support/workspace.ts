// Server packages the harness drives from the test process. `apps/web` neither declares nor may import
// them (eslint bans AuthN server entries and SQL packages), so each is required from its owning package's
// own installed tree, which also keeps one copy of `better-auth` and `drizzle-orm` per owner.
// Requires a prior workspace build (`buildWorkspace` in stack.ts).
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type { OperatorDatabase } from '@offscreen/infra-development/usage-operator';

export const REPO_ROOT = resolve(__dirname, '../../../..');

/** Narrows a value the harness knows is present; throws a named error instead of continuing on `undefined`. */
export function must<T>(value: T | null | undefined, what: string): T {
  if (value === undefined || value === null) {
    throw new Error(`E2E harness: missing ${what}`);
  }
  return value;
}

/**
 * Requires `specifier` from `packageDir`'s tree and returns it as `T`. A module's member signatures
 * cannot be checked at run time, so `T` is the harness's declared contract; what is checked is that
 * the module is an object that has every member named in `members`, so a renamed export fails here.
 */
export function loadFrom<T>(
  packageDir: string,
  specifier: string,
  members: readonly (keyof T & string)[],
): T {
  const loaded: unknown = createRequire(
    join(REPO_ROOT, packageDir, 'package.json'),
  )(specifier);
  if (!hasMembers<T>(loaded, members)) {
    throw new Error(
      `E2E harness: ${packageDir} ${specifier} lacks ${members.join(', ')}`,
    );
  }
  return loaded;
}

function hasMembers<T>(
  value: unknown,
  members: readonly (keyof T & string)[],
): value is T {
  return (
    typeof value === 'object' &&
    value !== null &&
    members.every((name) => Reflect.get(value, name) !== undefined)
  );
}

/** The structural slice of `@offscreen/db` the harness uses. */
export interface DatabaseHandle {
  readonly db: OperatorDatabase;
  close(): Promise<void>;
}

export function openDatabase(url: string, max = 1): DatabaseHandle {
  const db = loadFrom<{
    createDatabase(config: unknown, onError: () => void): DatabaseHandle;
    readDatabaseConfig(env: Record<string, string>): unknown;
  }>('packages/foundation/db', './dist/src/index.js', [
    'createDatabase',
    'readDatabaseConfig',
  ]);
  return db.createDatabase(
    db.readDatabaseConfig({ DATABASE_URL: url, DB_POOL_MAX: String(max) }),
    () => undefined,
  );
}
