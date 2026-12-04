/**
 * Where the Next server reaches the API. Two literal origins only: loopback for host
 * development and the in-network service name for deployments. No header, hostname or
 * environment fallback decides the upstream.
 */
export const DEV_API_ORIGIN = 'http://127.0.0.1:3001';
export const SERVICE_API_ORIGIN = 'http://game-api:3001';

/** The validated API origin, or null when the binding is missing or not permitted here. */
export function resolveApiInternalUrl(
  value: string | undefined,
  nodeEnv: string | undefined,
): string | null {
  if (value === SERVICE_API_ORIGIN) return value;
  if (value === DEV_API_ORIGIN && nodeEnv === 'development') return value;
  return null;
}
