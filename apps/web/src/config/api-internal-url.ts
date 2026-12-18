/**
 * Where the Next server reaches the API. Two shapes only: the in-network service name
 * for deployments and, in development, the canonical native HTTPS loopback origin with an
 * explicit port. No header, hostname or environment fallback decides the upstream.
 */
export const SERVICE_API_ORIGIN = 'http://game-api:3001';

const DEV_API_ORIGIN_PATTERN = /^https:\/\/127\.0\.0\.1:([1-9][0-9]{3,4})$/;

/** The validated development origin (explicit port 1024..65535), or null. */
export function resolveDevApiOrigin(value: string | undefined): string | null {
  const match = value === undefined ? null : DEV_API_ORIGIN_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const port = Number(match[1]);
  return port >= 1024 &&
    port <= 65535 &&
    value === `https://127.0.0.1:${String(port)}`
    ? value
    : null;
}

/** The validated API origin, or null when the binding is missing or not permitted here. */
export function resolveApiInternalUrl(
  value: string | undefined,
  nodeEnv: string | undefined,
): string | null {
  if (value === SERVICE_API_ORIGIN) {
    return value;
  }
  if (nodeEnv === 'development') {
    return resolveDevApiOrigin(value);
  }
  return null;
}
