// The optional observability group: setup and validation.
import { join } from 'node:path';
import { port, secret } from './values.mjs';
import { otherOptionalPorts } from './optional-ports.mjs';
import { ROLE_FILES } from './role-files.mjs';
import { exists, serialize, writeExclusive } from './private-files.mjs';

/** Grafana administrator credential: read by Compose and the readiness check, never an emitted role. */
const GRAFANA_ADMIN_FILE = '.env.observability.grafana';

/**
 * Observability: the Grafana administrator credential, then the ports file, so a failed setup never
 * looks configured. Either file present refuses any later setup.
 */
export function setupObservability(
  root,
  compose,
  requestedOtlp,
  requestedGrafana,
) {
  const otlpPort = port(requestedOtlp, 'otlp port');
  const grafanaPort = port(requestedGrafana, 'grafana port');
  if (otlpPort === grafanaPort)
    throw new Error('otlp port and grafana port must differ');
  const selected = [otlpPort, grafanaPort];
  if (selected.some((p) => [compose.web, compose.api, compose.pg].includes(p)))
    throw new Error('observability ports must differ from the base ports');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  const taken = otherOptionalPorts(
    root,
    project,
    ROLE_FILES.observabilityPorts,
  );
  if (selected.some((p) => taken.includes(p)))
    throw new Error(
      'observability ports must differ from other optional ports',
    );
  const portsFile = join(root, ROLE_FILES.observabilityPorts);
  const adminFile = join(root, GRAFANA_ADMIN_FILE);
  if (exists(portsFile) || exists(adminFile))
    throw new Error(
      'observability state already exists; setup never overwrites or adopts it',
    );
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
export function validateObservabilityRole(values, compose) {
  const name = ROLE_FILES.observabilityPorts;
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  const ports = [
    port(values.OTLP_PORT, 'OTLP_PORT'),
    port(values.GRAFANA_PORT, 'GRAFANA_PORT'),
  ];
  if (ports[0] === ports[1])
    throw new Error(`${name}: OTLP_PORT and GRAFANA_PORT must differ`);
  if (ports.some((p) => [compose.web, compose.api, compose.pg].includes(p)))
    throw new Error(`${name}: an observability port collides with a base port`);
}
