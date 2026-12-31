// The ports the optional services already hold.
import { join } from 'node:path';
import { readPrivateRole } from './key-value-files.ts';
import { exists } from './private-files.ts';
import { FILE_KEYS, ROLE_FILES } from './role-files.ts';
import { port } from './values.ts';

/** Optional port metadata that a new optional port must not collide with (read-only; a service skips its own file). */
const OPTIONAL_PORT_ROLES = [
  'redisPorts',
  'rabbitmqPorts',
  'objectsPorts',
  'temporalPorts',
  'observabilityPorts',
  'phoenixPorts',
] as const;

/** Ports of other optional services already configured; any unreadable or malformed one refuses. */
export function otherOptionalPorts(
  root: string,
  project: string,
  own: string,
): number[] {
  return OPTIONAL_PORT_ROLES.filter(
    (role) => ROLE_FILES[role] !== own && exists(join(root, ROLE_FILES[role])),
  ).flatMap((role) => {
    const name = ROLE_FILES[role];
    const values = readPrivateRole(root, role);
    if (values.COMPOSE_PROJECT_NAME !== project) {
      throw new Error(`${name} belongs to another checkout`);
    }
    return FILE_KEYS[role]
      .slice(1)
      .map((key) => port(values[key], `${name} ${key}`));
  });
}
