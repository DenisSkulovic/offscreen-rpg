// The optional Temporal dev server: setup and validation.
import { join } from 'node:path';
import { port } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { RoleValues } from './role-files.ts';
import { serialize } from './key-value-files.ts';
import { exists, writeExclusive } from './private-files.ts';
import { assertOwnProject, isBasePort, readCompose } from './checkout.ts';
import type { Compose } from './checkout.ts';

/** Temporal dev server metadata: two distinct ports, no secret material, exclusive create. */
export function setupTemporal(
  root: string,
  compose: Compose,
  requested: string | undefined,
  requestedUi: string | undefined,
): string {
  const temporalPort = port(requested, 'temporal port');
  const uiPort = port(requestedUi, 'temporal ui port');
  if (temporalPort === uiPort) {
    throw new Error('temporal port and ui port must differ');
  }
  if (isBasePort(compose, temporalPort) || isBasePort(compose, uiPort)) {
    throw new Error('temporal ports must differ from the base ports');
  }
  const taken = otherOptionalPorts(
    root,
    compose.values.COMPOSE_PROJECT_NAME,
    ROLE_FILES.temporalPorts,
  );
  if (taken.includes(temporalPort) || taken.includes(uiPort)) {
    throw new Error('temporal ports must differ from other optional ports');
  }
  const target = join(root, ROLE_FILES.temporalPorts);
  if (exists(target)) {
    throw new Error(
      `${target} already exists; setup never overwrites or adopts temporal state`,
    );
  }
  writeExclusive(
    target,
    serialize({
      COMPOSE_PROJECT_NAME: compose.values.COMPOSE_PROJECT_NAME,
      TEMPORAL_PORT: temporalPort,
      TEMPORAL_UI_PORT: uiPort,
    }),
    0o600,
  );
  return compose.values.COMPOSE_PROJECT_NAME;
}

/** Temporal ports role shape; no credentials exist for the dev server. */
export function validateTemporalRole(
  values: RoleValues<'temporalPorts'>,
  compose: Compose,
): void {
  const name = ROLE_FILES.temporalPorts;
  assertOwnProject(name, values, compose);
  const temporalPort = port(values.TEMPORAL_PORT, `${name}: TEMPORAL_PORT`);
  const uiPort = port(values.TEMPORAL_UI_PORT, `${name}: TEMPORAL_UI_PORT`);
  if (temporalPort === uiPort) {
    throw new Error(`${name}: TEMPORAL_PORT and TEMPORAL_UI_PORT must differ`);
  }
  if (isBasePort(compose, temporalPort) || isBasePort(compose, uiPort)) {
    throw new Error(`${name}: a Temporal port collides with a base port`);
  }
}

/** A Temporal port another optional service holds refuses admission. */
export function admitTemporal(
  root: string,
  values: RoleValues<'temporalPorts'>,
): void {
  const taken = otherOptionalPorts(
    root,
    readCompose(root).values.COMPOSE_PROJECT_NAME,
    ROLE_FILES.temporalPorts,
  );
  if (
    taken.includes(Number(values.TEMPORAL_PORT)) ||
    taken.includes(Number(values.TEMPORAL_UI_PORT))
  ) {
    throw new Error('temporal port collides with another optional port');
  }
}
