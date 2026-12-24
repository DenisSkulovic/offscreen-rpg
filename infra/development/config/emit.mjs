// One validated role's variables, for scripts/dev.sh (never to a terminal).
import { readRole } from './role.mjs';
import { admitPhoenix, readPhoenixIngestKey } from './phoenix.mjs';
import { playApi, playWorker } from './play.mjs';
import { findAdminProfile, readAdminProfile } from './admin-profile.mjs';
import { admitRedis } from './redis.mjs';
import { admitTemporal } from './temporal.mjs';
import { derivedEnv, validateIdentity } from '../host-identity.mjs';
import { projectName } from './checkout.mjs';
import { playConfigured } from './play-files.mjs';

export const SENTINEL = 'OFFSCREEN_CONFIG_OK';

/** Projections that are not a role file: the Worker's agent tracing environment. */
const PROJECTIONS = {
  agentTracingClient(root) {
    const phoenixPort = readRole(root, 'phoenixPorts').PHOENIX_PORT;
    return {
      AGENT_TRACING_ENDPOINT: `http://127.0.0.1:${phoenixPort}/v1/traces`,
      AGENT_TRACING_API_KEY: readPhoenixIngestKey(root),
    };
  },
};

function frame(entries) {
  return `${entries.map(([key, value]) => `${key}=${value}\0`).join('')}${SENTINEL}\0`;
}

/** Only `api-start` asks for this, and only the Admin password leaves the profile this way. */
function adminFrame(root) {
  if (findAdminProfile(root) !== 'active')
    throw new Error('local Admin access is not active');
  const { databaseUrl } = readAdminProfile(root, 'active');
  return frame([['ADMIN_DATABASE_URL', databaseUrl]]);
}

/** The checks of an optional service's role beyond its file; `admit` adds the port collisions. */
function admitService(root, role, values, admit) {
  if (role.startsWith('redis')) admitRedis(root, role, values, admit);
  if (admit && role === 'temporalPorts') admitTemporal(root, values);
  if (admit && role === 'phoenixPorts') admitPhoenix(root, values);
}

/** The role file's entries and, for API and Web, what is derived from the checkout. */
function roleEntries(root, role, values) {
  let entries = Object.entries(values);
  if (role === 'api' || role === 'web') {
    validateIdentity(root, projectName(root), {
      key: role === 'api',
    });
    entries = [...entries, ...Object.entries(derivedEnv(root, role))];
  }
  if (role === 'api' && playConfigured(root))
    entries = [...entries, ...Object.entries(playApi(root))];
  return entries;
}

/**
 * NUL-delimited KEY=value entries followed by the success sentinel. API and Web additionally receive
 * their derived host-identity entries (paths only, never contents) after the identity validates.
 */
export function emit(root, role, { admit = false } = {}) {
  const projected = Object.hasOwn(PROJECTIONS, role);
  if (admit && (projected || role === 'admin'))
    throw new Error(`${role} takes no admit action`);
  if (projected) return frame(Object.entries(PROJECTIONS[role](root)));
  if (role === 'worker') return frame(Object.entries(playWorker(root)));
  if (role === 'admin') return adminFrame(root);
  const values = readRole(root, role);
  admitService(root, role, values, admit);
  return frame(roleEntries(root, role, values));
}
