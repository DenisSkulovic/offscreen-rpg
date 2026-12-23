import type { Sent } from '../../src/fal/http.types.js';

/** What `SingleSendClient` gives for an answered request; a string body is sent as written. */
export function answered(
  status: number,
  body: unknown = {},
  headers: Record<string, string> = {},
): Sent {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    kind: 'response',
    status,
    headers: new Headers(headers),
    bytes: new TextEncoder().encode(text),
  };
}

export const lost: Sent = { kind: 'failed', reason: 'transport' };
