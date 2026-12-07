// Server packages the harness drives from the test process. `apps/web` neither declares nor may import
// them (eslint bans AuthN server entries and SQL packages), so each is required from its owning package's
// own installed tree, which also keeps one copy of `better-auth` and `drizzle-orm` per owner.
// Requires a prior workspace build (`buildWorkspace` in stack.ts).
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

export const REPO_ROOT = resolve(__dirname, '../../../..');

export function loadFrom<T>(packageDir: string, specifier: string): T {
  return createRequire(join(REPO_ROOT, packageDir, 'package.json'))(
    specifier,
  ) as T;
}

/** The structural slice of `@offscreen/db` the harness uses. */
export interface DatabaseHandle {
  readonly db: unknown;
  close(): Promise<void>;
}

export function openDatabase(url: string, max = 1): DatabaseHandle {
  const db = loadFrom<{
    createDatabase(config: unknown, onError: () => void): DatabaseHandle;
    readDatabaseConfig(env: Record<string, string>): unknown;
  }>('packages/foundation/db', './dist/src/index.js');
  return db.createDatabase(
    db.readDatabaseConfig({ DATABASE_URL: url, DB_POOL_MAX: String(max) }),
    () => undefined,
  );
}
