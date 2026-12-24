// Setup of one named optional service.
import { readCompose } from './checkout.mjs';
import { setupPhoenix } from './phoenix.mjs';
import { setupTemporal } from './temporal.mjs';
import { setupObservability } from './observability.mjs';
import { setupObjects } from './objects.mjs';
import { setupRedis } from './redis.mjs';

/** Optional services admitted by `setupService`. */
const SERVICES = ['phoenix', 'redis', 'temporal', 'objects', 'observability'];

/**
 * Explicit setup of one optional service: absent destinations only, private role files, no Docker.
 * Redis passwords are generated here and written only to 0600 role files; the ACL holds hashes only.
 * Temporal dev has no credentials: only its project-bound ports file is written.
 * Observability takes the OTLP port as `port` and the Grafana port as `uiPort`.
 */
export function setupService(root, service, { port: requested, uiPort } = {}) {
  if (!SERVICES.includes(service))
    throw new Error(`unknown optional service ${service}`);
  const compose = readCompose(root);
  if (service === 'phoenix') return setupPhoenix(root, compose, requested);
  if (service === 'temporal')
    return setupTemporal(root, compose, requested, uiPort);
  if (service === 'observability')
    return setupObservability(root, compose, requested, uiPort);
  if (service === 'objects') return setupObjects(root, compose, requested);
  return setupRedis(root, compose, requested);
}
