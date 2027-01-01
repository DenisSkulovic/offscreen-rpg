// One validated role's variables, for scripts/dev.sh (never to a terminal).
import { readRole } from './role.ts';
import { admitPhoenix, readPhoenixIngestKey } from './phoenix.ts';
import { playApi, playWorker } from './play.ts';
import { findAdminProfile, readAdminProfile } from './admin-profile.ts';
import { admitRedis, admitRedisPort } from './redis.ts';
import { admitTemporal } from './temporal.ts';
import { admitRabbitmq, admitRabbitmqPorts } from './rabbitmq.ts';
import { derivedEnv, validateIdentity } from '../host-identity.ts';
import { projectName } from './checkout.ts';
import { playConfigured } from './play-files.ts';
import { paymentApi } from './payment.ts';
import { isRole } from './role-files.ts';
import type { Role } from './role-files.ts';

export const SENTINEL = 'OFFSCREEN_CONFIG_OK';

/** The Worker's agent tracing environment, which is no role file. */
function agentTracing(root: string): Record<string, string> {
  const phoenixPort = readRole(root, 'phoenixPorts').PHOENIX_PORT;
  return {
    AGENT_TRACING_ENDPOINT: `http://127.0.0.1:${phoenixPort}/v1/traces`,
    AGENT_TRACING_API_KEY: readPhoenixIngestKey(root),
  };
}

function frame(entries: Readonly<Record<string, string>>): string {
  return `${Object.entries(entries)
    .map(([key, value]) => `${key}=${value}\0`)
    .join('')}${SENTINEL}\0`;
}

/** Only `api-start` asks for this, and only the Admin password leaves the profile this way. */
function adminEnvironment(root: string): Record<string, string> {
  if (findAdminProfile(root) !== 'active') {
    throw new Error('local Admin access is not active');
  }
  const { databaseUrl } = readAdminProfile(root, 'active');
  return { ADMIN_DATABASE_URL: databaseUrl };
}

/** An optional service's checks before it starts: no other service holds its ports. */
function admitService(root: string, role: Role): void {
  if (role === 'redisPorts') {
    admitRedisPort(root, readRole(root, role));
  }
  if (role === 'rabbitmqPorts') {
    admitRabbitmqPorts(root, readRole(root, role));
  }
  if (role === 'temporalPorts') {
    admitTemporal(root, readRole(root, role));
  }
  if (role === 'phoenixPorts') {
    admitPhoenix(root, readRole(root, role));
  }
}

/** The role file's entries and, for API and Web, what is derived from the checkout. */
function roleEnvironment(root: string, role: Role): Record<string, string> {
  const values = readRole(root, role);
  if (role.startsWith('redis')) {
    admitRedis(root);
  }
  if (role.startsWith('rabbitmq')) {
    admitRabbitmq(root);
  }
  if (role !== 'api' && role !== 'web') {
    return values;
  }
  validateIdentity(root, projectName(root), { key: role === 'api' });
  return {
    ...values,
    ...derivedEnv(root, role),
    ...(role === 'api' && paymentApi(root)),
    ...(role === 'api' && playConfigured(root) && playApi(root)),
  };
}

/** What has a name here but no role file of its own. */
const COMPOSED: Readonly<
  Record<string, (root: string) => Readonly<Record<string, string>>>
> = {
  agentTracingClient: agentTracing,
  worker: playWorker,
  admin: adminEnvironment,
};

/**
 * NUL-delimited KEY=value entries followed by the success sentinel. API and Web additionally receive
 * their derived host-identity entries (paths only, never contents) after the identity validates.
 */
export function emit(
  root: string,
  role: string,
  { admit = false } = {},
): string {
  if (admit && (role === 'agentTracingClient' || role === 'admin')) {
    throw new Error(`${role} takes no admit action`);
  }
  const composed = Object.hasOwn(COMPOSED, role) ? COMPOSED[role] : undefined;
  if (composed) {
    return frame(composed(root));
  }
  if (!isRole(role)) {
    throw new Error(`unknown role ${role}`);
  }
  const environment = roleEnvironment(root, role);
  if (admit) {
    admitService(root, role);
  }
  return frame(environment);
}
