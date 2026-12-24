// This checkout: its project name, database and base `.env.compose` configuration.
import { readPrivateRole } from './private-files.mjs';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { COMPOSE_KEYS } from './role-files.mjs';
import { legacyPort, port } from './values.mjs';

export const DATABASE = 'game';

/** Reserved API port of the DB-only E1 compose shape that has no API_PORT key. */
export const LEGACY_API_PORT = 3001;

/** Project name derived from the canonical checkout path, never from a branch or supplied name. */
export function projectName(root) {
  return `offscreen-${createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 16)}`;
}

export function uri(role, password, postgresPort) {
  return `postgresql://${role}:${password}@127.0.0.1:${postgresPort}/${DATABASE}`;
}

/** Validate compose; the legacy DB-only shape (no API_PORT) is reported with `legacy: true`. */
export function readCompose(root) {
  const legacyKeys = COMPOSE_KEYS.filter((key) => key !== 'API_PORT');
  const values = readPrivateRole(root, 'compose', [COMPOSE_KEYS, legacyKeys]);
  const legacy = !('API_PORT' in values);
  if (values.COMPOSE_PROJECT_NAME !== projectName(root))
    throw new Error(
      'configuration belongs to another checkout; run setup in this one',
    );
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(values.DOCKER_CONTEXT))
    throw new Error('.env.compose: DOCKER_CONTEXT is not an ordinary name');
  let web;
  let api;
  let pg;
  if (legacy) {
    web = legacyPort(values.WEB_PORT, 'WEB_PORT');
    pg = legacyPort(values.POSTGRES_PORT, 'POSTGRES_PORT');
    api = LEGACY_API_PORT;
  } else {
    web = port(values.WEB_PORT, 'WEB_PORT');
    api = port(values.API_PORT, 'API_PORT');
    pg = port(values.POSTGRES_PORT, 'POSTGRES_PORT');
  }
  if (new Set([web, api, pg]).size !== 3)
    throw new Error('.env.compose: web, api and postgres ports must differ');
  return { values, legacy, web, api, pg };
}
