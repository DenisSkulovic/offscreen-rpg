const MAX_API_KEY_LENGTH = 512;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

function isAcceptedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.username || url.password) {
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
  ].some((headers) => headers?.trim());
}

export function isAcceptedConfig(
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
