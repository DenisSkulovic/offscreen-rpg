import type { AgentTracingDiagnostic } from './agent-tracing.types.js';

export type AgentTracingDecision =
  | { readonly kind: 'off' }
  | { readonly kind: 'refused'; readonly diagnostic: AgentTracingDiagnostic }
  | {
      readonly kind: 'start';
      readonly endpoint: string;
      readonly apiKey: string;
    };

const MAX_API_KEY_LENGTH = 512;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

/** Off without an endpoint and a key, refused with only one or an unsafe one, else started. */
export function decideAgentTracing(
  {
    endpoint,
    apiKey,
  }: {
    readonly endpoint?: string | undefined;
    readonly apiKey?: string | undefined;
  },
  env: NodeJS.ProcessEnv,
): AgentTracingDecision {
  const url = endpoint ?? '';
  const key = apiKey ?? '';
  if (url === '' && key === '') {
    return { kind: 'off' };
  }
  if (url === '' || key === '' || !isAcceptedConfig(url, key, env)) {
    return { kind: 'refused', diagnostic: 'agent_tracing_config_invalid' };
  }
  return { kind: 'start', endpoint: url, apiKey: key };
}

function isAcceptedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') {
    return false;
  }
  // A bearer key travels in clear only to this machine.
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  );
}

/** A header value: printable ASCII without spaces. */
function isAcceptedKey(apiKey: string): boolean {
  return apiKey.length <= MAX_API_KEY_LENGTH && /^[\x21-\x7e]+$/.test(apiKey);
}

/** The native exporter would add these to every request, whatever the options say. */
function hasAmbientExporterHeaders(env: NodeJS.ProcessEnv): boolean {
  return [
    env.OTEL_EXPORTER_OTLP_HEADERS,
    env.OTEL_EXPORTER_OTLP_TRACES_HEADERS,
  ].some((headers) => (headers ?? '').trim() !== '');
}

function isAcceptedConfig(
  endpoint: string,
  apiKey: string,
  env: NodeJS.ProcessEnv,
): boolean {
  return (
    isAcceptedEndpoint(endpoint) &&
    isAcceptedKey(apiKey) &&
    !hasAmbientExporterHeaders(env)
  );
}
