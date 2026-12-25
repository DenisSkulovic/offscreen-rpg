import { toEndpointUrl } from './transport.rules.js';
import type {
  LiveTransportConfig,
  ProviderEndpoint,
} from './transport.types.js';

/** OpenRouter itself. A redirect is never followed (MOD-4, MOD-151). */
export class OpenRouterClient implements ProviderEndpoint {
  readonly supplier = 'openrouter';
  readonly apiKey: string;

  constructor(private readonly config: LiveTransportConfig) {
    this.apiKey = config.apiKey;
  }

  async postWire(
    wire: Uint8Array<ArrayBuffer>,
    request: Request,
    signal: AbortSignal,
  ): Promise<Response> {
    const { baseURL, endpointPath } = this.config;
    return await fetch(toEndpointUrl(baseURL, endpointPath), {
      method: 'POST',
      headers: request.headers,
      body: wire,
      redirect: 'error',
      signal,
    });
  }

  async findGeneration(
    generationId: string,
    signal: AbortSignal,
  ): Promise<Response> {
    const url = new URL(toEndpointUrl(this.config.baseURL, '/generation'));
    url.searchParams.set('id', generationId);
    return await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${this.apiKey}` },
      redirect: 'error',
      signal,
    });
  }
}
