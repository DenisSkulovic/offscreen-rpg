import type {
  ProviderEndpoint,
  ScriptedTransportConfig,
} from './transport.types.js';

/** A scripted provider in OpenRouter's place; nothing reaches a network (MOD-45, MOD-152). */
export class ScriptedProviderClient implements ProviderEndpoint {
  readonly supplier = 'scripted';
  readonly apiKey = 'scripted-not-a-key';

  constructor(private readonly config: ScriptedTransportConfig) {
    if (typeof config.script !== 'function') {
      throw new TypeError('scripted transport needs a script function');
    }
  }

  async postWire(
    wire: Uint8Array<ArrayBuffer>,
    _request: Request,
    signal: AbortSignal,
  ): Promise<Response> {
    signal.throwIfAborted();
    const response = await this.config.script(wire);
    if (!(response instanceof Response)) {
      throw new TypeError('script must return a Response');
    }
    return response;
  }

  async findGeneration(
    generationId: string,
    signal: AbortSignal,
  ): Promise<Response | undefined> {
    const { generation } = this.config;
    return await generation?.(generationId, signal);
  }
}
