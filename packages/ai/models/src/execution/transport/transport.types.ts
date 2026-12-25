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
export interface LiveTransportConfig extends TransportBounds {
  readonly kind: 'live';
  readonly apiKey: string;
}
export interface ScriptedTransportConfig extends TransportBounds {
  readonly kind: 'scripted';
  readonly script: WireScript;
  /** The scripted provider's generation record for an effect id; without it there is no provider to ask (MOD-133). */
  readonly generation?: GenerationScript;
}
export type TransportConfig = LiveTransportConfig | ScriptedTransportConfig;

export interface SendContext {
  /** Synchronous permit port: called with the exact request bytes; anything but `true` sends nothing (MOD-43). */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Never awaited, and must not throw: it is called on the consumer path. */
  readonly onEffectId: (id: string) => void | Promise<void>;
  readonly signal: AbortSignal;
  readonly guard?: { readonly recordRawBytes: (bytes: number) => void };
  /** Takes the request bytes in place of a permit and a send. */
  readonly onCapture?: (bytes: Uint8Array) => void;
}

/** The one external endpoint a transport sends to: OpenRouter, or a script standing in for it. */
export interface ProviderEndpoint {
  /** The billing supplier this sends through: a constant of its kind, whatever the configuration (MOD-38). */
  readonly supplier: 'openrouter' | 'scripted';
  /** For the provider's own `Authorization` header only. */
  readonly apiKey: string;
  readonly postWire: (
    wire: Uint8Array<ArrayBuffer>,
    request: Request,
    signal: AbortSignal,
  ) => Promise<Response>;
  /** GET of the provider's record of one generation; undefined when there is no provider to ask. */
  readonly findGeneration: (
    generationId: string,
    signal: AbortSignal,
  ) => Promise<Response | undefined>;
}
