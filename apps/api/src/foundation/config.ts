/**
 * Closed API Foundation E1 process configuration. Explicit values only: no
 * defaults, no port/address fallback, no caller routing override. Refusals are
 * static codes; no environment key or value is ever echoed.
 */

export const FOUNDATION_PROFILE = 'synthetic-e1';
export const FOUNDATION_TEMPORAL_ADDRESS = 'temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233';
export const FOUNDATION_TASK_QUEUE = 'agent-worker-e1-v1';

export const FOUNDATION_ENV = Object.freeze({
  profile: 'OFFSCREEN_API_FOUNDATION_PROFILE',
  namespace: 'OFFSCREEN_API_FOUNDATION_NAMESPACE',
  namespaceId: 'OFFSCREEN_API_FOUNDATION_NAMESPACE_ID',
  address: 'OFFSCREEN_API_FOUNDATION_ADDRESS',
  queue: 'OFFSCREEN_API_FOUNDATION_QUEUE',
  podUid: 'OFFSCREEN_API_FOUNDATION_POD_UID',
  podName: 'OFFSCREEN_API_FOUNDATION_POD_NAME',
} as const);

export type FoundationConfigRefusalCode =
  | 'config-unexpected-key'
  | 'config-credential-refused'
  | 'config-missing'
  | 'config-profile'
  | 'config-address'
  | 'config-queue'
  | 'config-namespace'
  | 'config-namespace-id'
  | 'config-pod-uid'
  | 'config-pod-name';

/** Static-code refusal; message is the code itself and never contains input. */
export class FoundationConfigRefusal extends Error {
  readonly code: FoundationConfigRefusalCode;
  constructor(code: FoundationConfigRefusalCode) {
    super(code);
    this.name = 'FoundationConfigRefusal';
    this.code = code;
  }
}

export interface FoundationConfig {
  readonly profile: typeof FOUNDATION_PROFILE;
  readonly namespace: string;
  readonly namespaceId: string;
  readonly address: typeof FOUNDATION_TEMPORAL_ADDRESS;
  readonly queue: typeof FOUNDATION_TASK_QUEUE;
  readonly podUid: string;
  readonly podName: string;
}

const ALLOWED_KEYS: ReadonlySet<string> = new Set(Object.values(FOUNDATION_ENV));
const OWN_PREFIX = /^OFFSCREEN_API_FOUNDATION_/i;
const SLOT_NAMESPACE = /^offscreen-dev-[1-9][0-9]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
/** Worker credential pattern plus the API's own forbidden resource families. */
const CREDENTIAL =
  /(^|_)(API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)($|_)|OTEL_EXPORTER_|^(OPENAI|ANTHROPIC|AWS|AZURE|GOOGLE)_/i;
const FORBIDDEN_FAMILY = /^(DATABASE_URL$|DB_|S3_|REDIS_|BETTER_AUTH_|AUTH_|OTEL_|OFFSCREEN_AGENT_)/i;

function field(env: Readonly<Record<string, string | undefined>>, name: string): string {
  const value = env[name];
  if (typeof value !== 'string' || value === '') throw new FoundationConfigRefusal('config-missing');
  return value;
}

export function parseFoundationConfig(env: Readonly<Record<string, string | undefined>>): FoundationConfig {
  for (const key of Object.keys(env)) {
    if (OWN_PREFIX.test(key) && !ALLOWED_KEYS.has(key)) throw new FoundationConfigRefusal('config-unexpected-key');
    if ((CREDENTIAL.test(key) || FORBIDDEN_FAMILY.test(key)) && env[key] !== undefined) {
      throw new FoundationConfigRefusal('config-credential-refused');
    }
  }
  if (field(env, FOUNDATION_ENV.profile) !== FOUNDATION_PROFILE) throw new FoundationConfigRefusal('config-profile');
  if (field(env, FOUNDATION_ENV.address) !== FOUNDATION_TEMPORAL_ADDRESS) {
    throw new FoundationConfigRefusal('config-address');
  }
  if (field(env, FOUNDATION_ENV.queue) !== FOUNDATION_TASK_QUEUE) throw new FoundationConfigRefusal('config-queue');
  const namespace = field(env, FOUNDATION_ENV.namespace);
  if (!SLOT_NAMESPACE.test(namespace)) throw new FoundationConfigRefusal('config-namespace');
  const namespaceId = field(env, FOUNDATION_ENV.namespaceId);
  if (!UUID.test(namespaceId)) throw new FoundationConfigRefusal('config-namespace-id');
  const podUid = field(env, FOUNDATION_ENV.podUid);
  if (!UUID.test(podUid)) throw new FoundationConfigRefusal('config-pod-uid');
  const podName = field(env, FOUNDATION_ENV.podName);
  if (!POD_NAME.test(podName)) throw new FoundationConfigRefusal('config-pod-name');
  return Object.freeze({
    profile: FOUNDATION_PROFILE,
    namespace,
    namespaceId,
    address: FOUNDATION_TEMPORAL_ADDRESS,
    queue: FOUNDATION_TASK_QUEUE,
    podUid,
    podName,
  });
}
