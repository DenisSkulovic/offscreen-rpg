// The optional observability group: setup and validation.
import { join } from 'node:path';
import { port, secret } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { RoleValues } from './role-files.ts';
import { serialize } from './key-value-files.ts';
import { exists, writeExclusive } from './private-files.ts';
import { assertOwnProject, isBasePort } from './checkout.ts';
import type { Compose } from './checkout.ts';

/** Grafana administrator credential: read by Compose and the readiness check, never an emitted role. */
const GRAFANA_ADMIN_FILE = '.env.observability.grafana';

/**
 * Observability: the Grafana administrator credential, then the ports file, so a failed setup never
 * looks configured. Either file present refuses any later setup.
 */
export function setupObservability(
  root: string,
  compose: Compose,
  requestedOtlp: string | undefined,
  requestedGrafana: string | undefined,
): string {
  const otlpPort = port(requestedOtlp, 'otlp port');
  const grafanaPort = port(requestedGrafana, 'grafana port');
  if (otlpPort === grafanaPort) {
    throw new Error('otlp port and grafana port must differ');
  }
  const selected = [otlpPort, grafanaPort];
  if (selected.some((p) => isBasePort(compose, p))) {
    throw new Error('observability ports must differ from the base ports');
  }
  const project = compose.values.COMPOSE_PROJECT_NAME;
  const taken = otherOptionalPorts(
    root,
    project,
    ROLE_FILES.observabilityPorts,
  );
  if (selected.some((p) => taken.includes(p))) {
    throw new Error(
      'observability ports must differ from other optional ports',
    );
  }
  const portsFile = join(root, ROLE_FILES.observabilityPorts);
  const adminFile = join(root, GRAFANA_ADMIN_FILE);
  if (exists(portsFile) || exists(adminFile)) {
    throw new Error(
      'observability state already exists; setup never overwrites or adopts it',
    );
  }
  writeExclusive(
    adminFile,
    serialize({
      GF_SECURITY_ADMIN_USER: 'admin',
      GF_SECURITY_ADMIN_PASSWORD: secret(),
    }),
    0o600,
  );
  writeExclusive(
    portsFile,
    serialize({
      COMPOSE_PROJECT_NAME: project,
      OTLP_PORT: otlpPort,
      GRAFANA_PORT: grafanaPort,
    }),
    0o600,
  );
  return project;
}

/** Observability ports role shape: base configuration only, so recovery ignores other optional files. */
export function validateObservabilityRole(
  values: RoleValues<'observabilityPorts'>,
  compose: Compose,
): void {
  const name = ROLE_FILES.observabilityPorts;
  assertOwnProject(name, values, compose);
  const otlpPort = port(values.OTLP_PORT, `${name}: OTLP_PORT`);
  const grafanaPort = port(values.GRAFANA_PORT, `${name}: GRAFANA_PORT`);
  if (otlpPort === grafanaPort) {
    throw new Error(`${name}: OTLP_PORT and GRAFANA_PORT must differ`);
  }
  if (isBasePort(compose, otlpPort) || isBasePort(compose, grafanaPort)) {
    throw new Error(`${name}: an observability port collides with a base port`);
  }
}
