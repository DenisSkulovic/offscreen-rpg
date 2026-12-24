// The ports the optional services already hold.
import { join } from 'node:path';
import { exists, readPrivateNamed } from './private-files.mjs';
import { port } from './values.mjs';

/** Optional port metadata that a new optional port must not collide with (read-only; a service skips its own file). */
const OPTIONAL_PORT_FILES = {
  '.env.redis.ports': ['COMPOSE_PROJECT_NAME', 'REDIS_PORT'],
  '.env.objects.ports': ['COMPOSE_PROJECT_NAME', 'OBJECT_STORAGE_PORT'],
  '.env.temporal.ports': [
    'COMPOSE_PROJECT_NAME',
    'TEMPORAL_PORT',
    'TEMPORAL_UI_PORT',
  ],
  '.env.observability.ports': [
    'COMPOSE_PROJECT_NAME',
    'OTLP_PORT',
    'GRAFANA_PORT',
  ],
  '.env.phoenix.ports': ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
};

/** Ports of other optional services already configured; any unreadable or malformed one refuses. */
export function otherOptionalPorts(root, project, own) {
  const ports = [];
  for (const [name, keys] of Object.entries(OPTIONAL_PORT_FILES)) {
    if (name === own || !exists(join(root, name))) continue;
    const values = readPrivateNamed(root, name, [keys]);
    if (values.COMPOSE_PROJECT_NAME !== project)
      throw new Error(`${name} belongs to another checkout`);
    for (const key of keys.slice(1))
      ports.push(port(values[key], `${name} ${key}`));
  }
  return ports;
}
