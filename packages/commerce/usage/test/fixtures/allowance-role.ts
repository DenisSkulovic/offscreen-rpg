// The local Admin login on a disposable target, granted by the same file local setup uses.
// `connectAdmin` refuses a cluster that already has any such role.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import { ALLOWANCE_GRANTS } from './grant-file.js';
import { urlFor, withClient, type Profile } from './postgres.js';

export const ALLOWANCE_ROLE = 'game_admin_allowance';

export interface AllowanceRole {
  readonly url: string;
  drop(client: Client): Promise<void>;
}

/** Needs the `dev` profile (database `game`) with migrations applied. */
export async function createAllowanceRole(
  profile: Profile,
): Promise<AllowanceRole> {
  const password = randomBytes(12).toString('hex');
  await withClient(
    urlFor(profile.admin, 'postgres', profile.admin.password, profile.db),
    async (c) => {
      await c.query(
        `CREATE ROLE ${ALLOWANCE_ROLE} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2 PASSWORD '${password}'`,
      );
      await c.query(await readFile(ALLOWANCE_GRANTS, 'utf8'));
    },
  );
  return {
    url: urlFor(profile.admin, ALLOWANCE_ROLE, password, profile.db),
    async drop(client) {
      await client.query(`DROP ROLE IF EXISTS ${ALLOWANCE_ROLE}`);
    },
  };
}
