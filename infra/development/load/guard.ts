/** Every server that `measure.sh` starts carries its own name, with this start, as `cluster_name`. */
const OWN_PREFIX = 'storyhand-load-';

/** DEV-72: only the server started by this run may be filled and measured. */
export function refuseForeignServer(
  cluster: string,
  started: string | undefined,
): void {
  if (started?.startsWith(OWN_PREFIX) !== true || cluster !== started) {
    throw new Error(
      `dev: pnpm dev:load refuses a database that it has not started itself (the server is named "${cluster}")`,
    );
  }
}
