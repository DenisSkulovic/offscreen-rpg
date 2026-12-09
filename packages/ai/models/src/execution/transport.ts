// Guarded send path for one physical provider request (DUR §7.1 step 3, §7.2 "Provider effect id").
// `fetchFor(ctx)` returns a `fetch` for the AI SDK provider. Before any I/O it pins the URL and method, bounds the
// request, offers the exact bytes to the caller's synchronous permit port and sends nothing when refused. It never
// follows a redirect, bounds the response and reports the provider effect id off the consumer path.

import type { WireScript } from './transport-scripted.js';

export type TransportBounds = {
  readonly baseURL: string;
  readonly endpointPath: '/chat/completions';
  readonly maxRequestBytes: number;
  readonly maxResponseBytes: number;
  /** Response header names, in order of preference, that may carry the provider generation id. */
  readonly effectIdHeaders: readonly string[];
};
export type LiveTransportConfig = TransportBounds & {
  readonly kind: 'live';
  readonly apiKey: string;
};
export type ScriptedTransportConfig = TransportBounds & {
  readonly kind: 'scripted';
  readonly script: WireScript;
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

export type WireCapture = { bytes?: Uint8Array };
export type SendContext = {
  /** Synchronous permit port: called with the exact request bytes; `false` means send nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Fire-and-forget; never awaited by the consumer path. */
  readonly onEffectId: (id: string) => void | Promise<void>;
  readonly signal: AbortSignal;
  readonly guard?: { recordRawBytes(bytes: number): void };
  readonly capture?: WireCapture;
};
export interface Transport {
  fetchFor(ctx: SendContext): typeof fetch;
  /** The provider settings the SDK needs; the key is for the provider's own `Authorization` header only. */
  providerSettings(): { readonly baseURL: string; readonly apiKey: string };
}

const isBound = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

function validate(config: TransportBounds): void {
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

export async function createTransport(
  config: TransportConfig,
): Promise<Transport> {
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
    wire: Uint8Array,
    request: Request,
    signal: AbortSignal,
  ) => Promise<Response>;
  let apiKey: string;
  if (config.kind === 'scripted') {
    const { createScriptedSender } = await import('./transport-scripted.js');
    const sender = createScriptedSender(config.script);
    send = (wire, _request, signal) => sender(wire, signal);
    apiKey = 'scripted-not-a-key';
  } else {
    apiKey = config.apiKey;
    send = (wire, request, signal) =>
      fetch(expectedUrl, {
        method: 'POST',
        headers: request.headers,
        body: wire as Uint8Array<ArrayBuffer>,
        redirect: 'error',
        signal,
      });
  }

  return {
    providerSettings: () => ({ baseURL: config.baseURL, apiKey }),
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
        if (ctx.consume(wire) !== true) {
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
