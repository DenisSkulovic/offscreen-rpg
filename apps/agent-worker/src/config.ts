/**
 * Exact process configuration. No defaults, no caller routing overrides, no
 * provider/credential/OTLP environment. Refusals are static codes only; no
 * environment value or key is ever echoed.
 */
import { Refusal } from './diagnostics.js';

export const PROFILE = 'synthetic-e1';
export const TEMPORAL_ADDRESS = 'temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233';
export const TASK_QUEUE = 'agent-worker-e1-v1';

export const ENV = Object.freeze({
  profile: 'OFFSCREEN_AGENT_PROFILE',
  namespace: 'OFFSCREEN_AGENT_NAMESPACE',
  namespaceId: 'OFFSCREEN_AGENT_NAMESPACE_ID',
  address: 'OFFSCREEN_AGENT_ADDRESS',
  queue: 'OFFSCREEN_AGENT_QUEUE',
  podUid: 'OFFSCREEN_AGENT_POD_UID',
  podName: 'OFFSCREEN_AGENT_POD_NAME',
  bundleSha256: 'OFFSCREEN_AGENT_BUNDLE_SHA256',
} as const);

const ALLOWED_KEYS: ReadonlySet<string> = new Set(Object.values(ENV));
const SLOT_NAMESPACE = /^offscreen-dev-[1-9][0-9]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Same pattern the Core qualification environment uses to refuse credentials. */
const CREDENTIAL =
  /(^|_)(API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)($|_)|OTEL_EXPORTER_|^(OPENAI|ANTHROPIC|AWS|AZURE|GOOGLE)_/i;

export interface AgentConfig {
  readonly profile: typeof PROFILE;
  readonly namespace: string;
  readonly namespaceId: string;
  readonly address: typeof TEMPORAL_ADDRESS;
  readonly queue: typeof TASK_QUEUE;
  readonly podUid: string;
  readonly podName: string;
  readonly bundleSha256: string;
}

function field(env: Readonly<Record<string, string | undefined>>, name: string): string {
  const value = env[name];
  if (typeof value !== 'string' || value === '') throw new Refusal('config-missing');
  return value;
}

export function parseConfig(env: Readonly<Record<string, string | undefined>>): AgentConfig {
  for (const key of Object.keys(env)) {
    if (/^OFFSCREEN_AGENT_/i.test(key) && !ALLOWED_KEYS.has(key)) throw new Refusal('config-unexpected-key');
    if (CREDENTIAL.test(key) && env[key] !== undefined) throw new Refusal('config-credential-refused');
  }
  if (field(env, ENV.profile) !== PROFILE) throw new Refusal('config-profile');
  if (field(env, ENV.address) !== TEMPORAL_ADDRESS) throw new Refusal('config-address');
  if (field(env, ENV.queue) !== TASK_QUEUE) throw new Refusal('config-queue');
  const namespace = field(env, ENV.namespace);
  if (!SLOT_NAMESPACE.test(namespace)) throw new Refusal('config-namespace');
  const namespaceId = field(env, ENV.namespaceId);
  if (!UUID.test(namespaceId)) throw new Refusal('config-namespace-id');
  const podUid = field(env, ENV.podUid);
  if (!UUID.test(podUid)) throw new Refusal('config-pod-uid');
  const podName = field(env, ENV.podName);
  if (!POD_NAME.test(podName)) throw new Refusal('config-pod-name');
  const bundleSha256 = field(env, ENV.bundleSha256);
  if (!SHA256.test(bundleSha256)) throw new Refusal('config-bundle-hash');
  return Object.freeze({
    profile: PROFILE,
    namespace,
    namespaceId,
    address: TEMPORAL_ADDRESS,
    queue: TASK_QUEUE,
    podUid,
    podName,
    bundleSha256,
  });
}
