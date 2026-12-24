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
  /** The scripted provider's generation record for an effect id; without it `readCharge` finds no provider to ask. */
  readonly generation?: GenerationScript;
};
export type TransportConfig = LiveTransportConfig | ScriptedTransportConfig;

export interface WireCapture {
  bytes?: Uint8Array;
}
export interface SendContext {
  /** Synchronous permit port: called with the exact request bytes; `false` means send nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Never awaited, and must not throw: it is called on the consumer path. */
  readonly onEffectId: (id: string) => void | Promise<void>;
  readonly signal: AbortSignal;
  readonly guard?: { recordRawBytes(bytes: number): void };
  readonly capture?: WireCapture;
}

/** The one external endpoint a transport sends to: OpenRouter, or a script standing in for it. */
export interface ProviderEndpoint {
  /** The billing supplier this sends through: a constant of its kind, whatever the configuration (MOD-38). */
  readonly supplier: 'openrouter' | 'scripted';
  /** For the provider's own `Authorization` header only. */
  readonly apiKey: string;
  postWire(
    wire: Uint8Array<ArrayBuffer>,
    request: Request,
    signal: AbortSignal,
  ): Promise<Response>;
  /** GET of the provider's record of one generation; undefined when there is no provider to ask. */
  readGeneration(
    generationId: string,
    signal: AbortSignal,
  ): Promise<Response> | undefined;
}
