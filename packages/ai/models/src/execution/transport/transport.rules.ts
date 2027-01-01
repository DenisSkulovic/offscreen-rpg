import { createHash } from 'node:crypto';
import type { TransportRefusal } from './transport.errors.js';

/** Callers outside the type system (plain JavaScript) may pass any kind (MOD-1). */
export function requireTransportKind(kind: string): void {
  if (kind !== 'live' && kind !== 'scripted') {
    throw new TypeError('unknown transport kind');
  }
}

/** A model is booked under the supplier that its transport really bills through (MOD-181, MOD-38). */
export function requireSupplier(named: string, billed: string): void {
  if (named !== billed) {
    throw new TypeError(
      `the model names supplier ${named}, which its transport does not bill through`,
    );
  }
}

export function toEndpointUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + path;
}

/** Why a request may not be sent to the pinned endpoint, if it may not; its size is judged apart (MOD-2, MOD-148). */
export function findPinRefusal(
  request: Pick<Request, 'url' | 'method'>,
  expectedUrl: string,
): TransportRefusal | undefined {
  if (request.url !== expectedUrl) {
    return 'url';
  }
  return request.method === 'POST' ? undefined : 'method';
}

/** The generation id in OpenRouter's header, if it carries one (MOD-60). */
export function findEffectId(headers: Headers): string | undefined {
  const value = headers.get('x-generation-id')?.trim();
  return value === '' ? undefined : value;
}

/** The SHA-256 of the exact request bytes: what the permit compares and a recorded answer is keyed by (MOD-89, MOD-201). */
export function toWireDigest(wire: Uint8Array): string {
  return createHash('sha256').update(wire).digest('hex');
}
