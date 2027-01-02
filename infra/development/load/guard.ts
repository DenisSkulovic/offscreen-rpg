import process from 'node:process';
import { Client } from 'pg';

/** Every server that `own-server.sh` starts carries its own name, with this start, as `cluster_name`. */
const OWN_PREFIX = 'storyhand-load-';

/** DEV-72: only the server started by this run may be filled and measured. */
export function refuseForeignServer(
  cluster: string,
  started: string | undefined,
): void {
  if (started?.startsWith(OWN_PREFIX) !== true || cluster !== started) {
    throw new Error(
      `dev: the measurement refuses a database that it has not started itself (the server is named "${cluster}")`,
    );
  }
}

/** DEV-97: only the Redis started by this run, whose login has its name as the password, is used. */
export function refuseForeignRedis(
  url: string | undefined,
  started: string | undefined,
): void {
  const address =
    url !== undefined && URL.canParse(url) ? new URL(url) : undefined;
  if (
    started?.startsWith(OWN_PREFIX) !== true ||
    address?.hostname !== '127.0.0.1' ||
    address.password !== started
  ) {
    throw new Error(
      'dev: the measurement refuses a Redis that it has not started itself',
    );
  }
}

/** DEV-72, before anything is created on the server that `DB_TEST_ADMIN_URL` names. */
export async function refuseOtherServers(): Promise<void> {
  const client = new Client({
    connectionString: process.env.DB_TEST_ADMIN_URL,
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ cluster_name: string }>(
      'SHOW cluster_name',
    );
    refuseForeignServer(rows[0]?.cluster_name ?? '', process.env.LOAD_SERVER);
  } finally {
    await client.end();
  }
}
