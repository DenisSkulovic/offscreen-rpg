import type { TransportRefusal } from './transport.errors.js';
import type { TransportBounds } from './transport.types.js';

/** Callers outside the type system (plain JavaScript) may pass any kind or endpoint path (MOD-1, MOD-142 to MOD-145). */
export function requireTransportConfig(
  config: Omit<TransportBounds, 'endpointPath'> & {
    readonly kind: string;
    readonly endpointPath: string;
  },
): void {
  if (config.kind !== 'live' && config.kind !== 'scripted') {
    throw new TypeError('unknown transport kind');
  }
  if (
    !isBound(config.maxRequestBytes) ||
    !isBound(config.maxResponseBytes) ||
    config.endpointPath !== '/chat/completions' ||
    !Array.isArray(config.effectIdHeaders)
  ) {
    throw new TypeError('invalid transport config');
  }
  const url = new URL(config.baseURL);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('invalid transport baseURL');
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

/** The generation id in the first of the configured headers that carries one (MOD-60). */
export function findEffectId(
  headers: Headers,
  names: readonly string[],
): string | undefined {
  for (const name of names) {
    const value = headers.get(name.toLowerCase())?.trim();
    if (value !== undefined && value !== '') {
      return value;
    }
  }
  return undefined;
}

function isBound(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
