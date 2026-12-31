// Setup of one named optional service.
import { readCompose } from './checkout.ts';
import type { Compose } from './checkout.ts';
import { setupPhoenix } from './phoenix.ts';
import { setupTemporal } from './temporal.ts';
import { setupObservability } from './observability.ts';
import { setupObjects } from './objects.ts';
import { setupRedis } from './redis.ts';
import { setupRabbitmq } from './rabbitmq.ts';

/** The ports asked for. Observability takes the OTLP port first and the Grafana port second. */
type Ports = readonly (string | undefined)[];

/** Optional services admitted by `setupService`, and the number of ports each takes. */
const SERVICES = {
  phoenix: {
    ports: 1,
    setup: (root: string, compose: Compose, [port]: Ports) =>
      setupPhoenix(root, compose, port),
  },
  redis: {
    ports: 1,
    setup: (root: string, compose: Compose, [port]: Ports) =>
      setupRedis(root, compose, port),
  },
  rabbitmq: {
    ports: 2,
    setup: (root: string, compose: Compose, [port, managementPort]: Ports) =>
      setupRabbitmq(root, compose, port, managementPort),
  },
  temporal: {
    ports: 2,
    setup: (root: string, compose: Compose, [port, uiPort]: Ports) =>
      setupTemporal(root, compose, port, uiPort),
  },
  objects: {
    ports: 1,
    setup: (root: string, compose: Compose, [port]: Ports) =>
      setupObjects(root, compose, port),
  },
  observability: {
    ports: 2,
    setup: (root: string, compose: Compose, [port, uiPort]: Ports) =>
      setupObservability(root, compose, port, uiPort),
  },
};

type Service = keyof typeof SERVICES;

const isService = (name: string): name is Service =>
  Object.hasOwn(SERVICES, name);

/** Whether this names a service and gives as many ports as it takes. */
export const isServiceRequest = (
  name: string | undefined,
  ports: Ports,
): name is Service =>
  name !== undefined &&
  isService(name) &&
  SERVICES[name].ports === ports.length;

/**
 * Explicit setup of one optional service: absent destinations only, private role files, no Docker.
 * Redis passwords are generated here and written only to 0600 role files; the ACL holds hashes only.
 * Temporal dev has no credentials: only its project-bound ports file is written.
 */
export function setupService(
  root: string,
  service: Service,
  ...ports: Ports
): string {
  return SERVICES[service].setup(root, readCompose(root), ports);
}
