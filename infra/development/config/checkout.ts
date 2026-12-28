// This checkout: its project name, database and base `.env.compose` configuration.
import { readPrivateRole } from './key-value-files.ts';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import type { RoleValues } from './role-files.ts';
import { legacyPort, port } from './values.ts';

export const DATABASE = 'game';

/** Reserved API port of the DB-only E1 compose shape that has no API_PORT key. */
const LEGACY_API_PORT = 3001;

/** The base configuration of a checkout and the three ports it holds. */
export interface Compose {
  values: RoleValues<'compose'>;
  /** The DB-only shape without `API_PORT`. */
  legacy: boolean;
  web: number;
  api: number;
  pg: number;
}

/** Project name derived from the canonical checkout path, never from a branch or supplied name. */
export function projectName(root: string): string {
  return `offscreen-${createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 16)}`;
}

export function uri(
  role: string,
  password: string,
  postgresPort: number,
): string {
  return `postgresql://${role}:${password}@127.0.0.1:${String(postgresPort)}/${DATABASE}`;
}

export const isBasePort = (
  { web, api, pg }: Compose,
  candidate: number,
): boolean => [web, api, pg].includes(candidate);

/** An optional service's file must name this checkout's project. */
export function assertOwnProject(
  name: string,
  values: FileOfProject,
  compose: Compose,
): void {
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME) {
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  }
}

interface FileOfProject {
  readonly COMPOSE_PROJECT_NAME: string;
}

function readPorts(
  values: RoleValues<'compose'>,
): Pick<Compose, 'legacy' | 'web' | 'api' | 'pg'> {
  if (values.API_PORT === undefined) {
    return {
      legacy: true,
      web: legacyPort(values.WEB_PORT, '.env.compose: WEB_PORT'),
      pg: legacyPort(values.POSTGRES_PORT, '.env.compose: POSTGRES_PORT'),
      api: LEGACY_API_PORT,
    };
  }
  return {
    legacy: false,
    web: port(values.WEB_PORT, '.env.compose: WEB_PORT'),
    api: port(values.API_PORT, '.env.compose: API_PORT'),
    pg: port(values.POSTGRES_PORT, '.env.compose: POSTGRES_PORT'),
  };
}

/** Validate compose; the legacy DB-only shape (no API_PORT) is reported with `legacy: true`. */
export function readCompose(root: string): Compose {
  const values = readPrivateRole(root, 'compose');
  if (values.COMPOSE_PROJECT_NAME !== projectName(root)) {
    throw new Error(
      '.env.compose: COMPOSE_PROJECT_NAME belongs to another checkout',
    );
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(values.DOCKER_CONTEXT)) {
    throw new Error('.env.compose: DOCKER_CONTEXT is not an ordinary name');
  }
  const ports = readPorts(values);
  if (new Set([ports.web, ports.api, ports.pg]).size !== 3) {
    throw new Error('.env.compose: web, api and postgres ports must differ');
  }
  return { values, ...ports };
}
