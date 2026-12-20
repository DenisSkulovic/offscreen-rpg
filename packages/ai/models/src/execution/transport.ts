// The closed transport of one provider exchange. `fetchFor(ctx)` returns a `fetch` for the AI SDK provider: before any
// I/O it pins the URL and method, bounds the request, offers the exact bytes to the caller's synchronous permit port and
// sends nothing when refused. It never follows a redirect, bounds the response and reports the provider effect id off
// the consumer path. `readGeneration` reads the provider's record of one generation, for the supplier's charge.

/** A scripted provider's record of one generation, answered in place of the provider's `GET`. */
export type GenerationScript = (
  generationId: string,
  signal: AbortSignal,
) => Response | Promise<Response>;

/** A scripted provider: answers the exact permitted request bytes, never reaching a network. */
export type WireScript = (wire: Uint8Array) => Response | Promise<Response>;

export interface TransportBounds {
  readonly baseURL: string;
  readonly endpointPath: '/chat/completions';
  readonly maxRequestBytes: number;
  readonly maxResponseBytes: number;
  /** Response header names, in order of preference, that may carry the provider generation id. */
  readonly effectIdHeaders: readonly string[];
}
export type LiveTransportConfig = TransportBounds & {
  readonly kind: 'live';
  readonly apiKey: string;
};
export type ScriptedTransportConfig = TransportBounds & {
  readonly kind: 'scripted';
  readonly script: WireScript;
  /** The scripted provider's generation record for an effect id; without it a scripted step's charge is unresolved. */
  readonly generation?: GenerationScript;
};
export type TransportConfig = LiveTransportConfig | ScriptedTransportConfig;

export type TransportRefusal =
  'url' | 'method' | 'request-size' | 'permit' | 'redirect' | 'response-size';
export class TransportRefused extends Error {
  constructor(readonly reason: TransportRefusal) {
    super(`transport refused: ${reason}`);
    this.name = 'TransportRefused';
  }
}
/** Thrown by a capturing `fetch` after it stored the serialized request; nothing was sent. */
export class WireCaptured extends Error {
  constructor() {
    super('wire captured');
    this.name = 'WireCaptured';
  }
}

export interface WireCapture {
  bytes?: Uint8Array;
}
export interface SendContext {
  /** Synchronous permit port: called with the exact request bytes; `false` means send nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Fire-and-forget; never awaited by the consumer path. */
  readonly onEffectId: (id: string) => void | Promise<void>;
  readonly signal: AbortSignal;
  readonly guard?: { recordRawBytes(bytes: number): void };
  readonly capture?: WireCapture;
}
export interface Transport {
  /** The billing supplier this transport sends through: a constant of its kind, whatever the configuration (MOD-38). */
  readonly supplier: 'openrouter' | 'scripted';
  fetchFor(ctx: SendContext): typeof fetch;
  /** The provider settings the SDK needs; the key is for the provider's own `Authorization` header only. */
  providerSettings(): { readonly baseURL: string; readonly apiKey: string };
  /** GET of the provider's record of one generation; undefined when this transport has no provider to ask. */
  readGeneration(
    generationId: string,
    signal: AbortSignal,
  ): Promise<Response> | undefined;
}

const isBound = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

/** Callers outside the type system (plain JavaScript) may pass any endpoint path. */
function validate(
  config: Omit<TransportBounds, 'endpointPath'> & {
    readonly endpointPath: string;
  },
): void {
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

/** A refused config rejects the returned promise. */
export function createTransport(config: TransportConfig): Promise<Transport> {
  return new Promise((resolve) => {
    resolve(buildTransport(config));
  });
}

function buildTransport(config: TransportConfig): Transport {
  const kind = (config as { kind?: unknown }).kind;
  if (kind !== 'live' && kind !== 'scripted') {
    throw new TypeError('unknown transport kind');
  }
  validate(config);
  const expectedUrl = config.baseURL.replace(/\/+$/, '') + config.endpointPath;
  const effectHeaders = config.effectIdHeaders.map((name) =>
    name.toLowerCase(),
  );

  let send: (
    wire: Uint8Array<ArrayBuffer>,
    request: Request,
    signal: AbortSignal,
  ) => Promise<Response>;
  let apiKey: string;
  let readGeneration: Transport['readGeneration'];
  if (config.kind === 'scripted') {
    const { script } = config;
    if (typeof script !== 'function') {
      throw new TypeError('scripted transport needs a script function');
    }
    apiKey = 'scripted-not-a-key';
    send = async (wire, _request, signal) => {
      signal.throwIfAborted();
      const response = await script(wire);
      if (!(response instanceof Response)) {
        throw new TypeError('script must return a Response');
      }
      return response;
    };
    const { generation } = config;
    readGeneration = (id, signal) =>
      generation && Promise.resolve(generation(id, signal));
  } else {
    apiKey = config.apiKey;
    send = (wire, request, signal) =>
      fetch(expectedUrl, {
        method: 'POST',
        headers: request.headers,
        body: wire,
        redirect: 'error',
        signal,
      });
    const generationUrl = config.baseURL.replace(/\/+$/, '') + '/generation';
    readGeneration = (generationId, signal) => {
      const url = new URL(generationUrl);
      url.searchParams.set('id', generationId);
      return fetch(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${apiKey}` },
        redirect: 'error',
        signal,
      });
    };
  }

  return {
    supplier: config.kind === 'live' ? 'openrouter' : 'scripted',
    providerSettings: () => ({ baseURL: config.baseURL, apiKey }),
    readGeneration,
    fetchFor(ctx) {
      return async (input, init) => {
        const request = new Request(input, init);
        if (request.url !== expectedUrl) {
          throw new TransportRefused('url');
        }
        if (request.method !== 'POST') {
          throw new TransportRefused('method');
        }
        const wire = new Uint8Array(await request.arrayBuffer());
        if (wire.byteLength > config.maxRequestBytes) {
          throw new TransportRefused('request-size');
        }
        if (ctx.capture !== undefined) {
          ctx.capture.bytes = wire;
          throw new WireCaptured();
        }
        if (!ctx.consume(wire)) {
          throw new TransportRefused('permit');
        }
        const signal = AbortSignal.any([ctx.signal, request.signal]);
        const response = await send(wire, request, signal);
        if (response.status >= 300 && response.status < 400) {
          const body = response.body;
          if (body !== null) {
            void body.cancel().catch(() => undefined);
          }
          throw new TypeError('redirect refused');
        }
        let id: string | undefined;
        for (const name of effectHeaders) {
          const value = response.headers.get(name)?.trim();
          if (value) {
            id = value;
            break;
          }
        }
        if (id !== undefined) {
          const effectId = id;
          queueMicrotask(() => {
            try {
              void Promise.resolve(ctx.onEffectId(effectId)).catch(
                () => undefined,
              );
            } catch {
              // an effect-id port failure never reaches the consumer
            }
          });
        }
        // A response that arrives after the abort is reported above, then refused unread.
        if (signal.aborted) {
          if (response.body !== null) {
            void response.body.cancel().catch(() => undefined);
          }
          throw signal.reason ?? new DOMException('aborted', 'AbortError');
        }
        if (response.body === null) {
          return response;
        }
        let received = 0;
        const bounded = response.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              received += chunk.byteLength;
              ctx.guard?.recordRawBytes(chunk.byteLength);
              if (received > config.maxResponseBytes) {
                controller.error(new TransportRefused('response-size'));
                return;
              }
              controller.enqueue(chunk);
            },
          }),
        );
        return new Response(bounded, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      };
    },
  };
}
