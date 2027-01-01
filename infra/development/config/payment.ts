// What the API and the Worker get where payment is tried with a test key and the message broker is set
// up (DEV-84).
import { join } from 'node:path';
import { exists } from './private-files.ts';
import { readRole } from './role.ts';
import { ROLE_FILES } from './role-files.ts';

const TEST_KEY = /^[sr]k_test_/;

/** The API role file's values where payment events go over the broker. */
function overBroker(root: string) {
  const api = readRole(root, 'api');
  return TEST_KEY.test(api.STRIPE_SECRET_KEY ?? '') &&
    exists(join(root, ROLE_FILES.rabbitmqPorts))
    ? api
    : undefined;
}

export function paymentApi(root: string): Record<string, string> {
  return overBroker(root) === undefined
    ? {}
    : { RABBITMQ_URL: readRole(root, 'rabbitmqApi').RABBITMQ_URL };
}

/** The Worker's roles, and what the role `billing` asks beside the database (WRK-108). */
export function paymentWorker(root: string): Record<string, string> {
  const api = overBroker(root);
  if (api === undefined) {
    return { WORKER_ROLES: 'story-play' };
  }
  return {
    WORKER_ROLES: 'story-play,billing',
    // Each role opens its own pool: with the API's 2, they stay within the login's 8 connections.
    DB_POOL_MAX: '3',
    RABBITMQ_URL: readRole(root, 'rabbitmqBillingWorker').RABBITMQ_URL,
    STRIPE_SECRET_KEY: api.STRIPE_SECRET_KEY ?? '',
    STRIPE_MEMBERSHIP_PRICE_ID: api.STRIPE_MEMBERSHIP_PRICE_ID ?? '',
  };
}
