import {
  TransportRefusedError,
  WireCapturedError,
} from './transport.errors.js';
import {
  findEffectId,
  findPinRefusal,
  toEndpointUrl,
} from './transport.rules.js';
import type {
  ProviderEndpoint,
  SendContext,
  TransportBounds,
} from './transport.types.js';

/** The closed transport of one provider exchange, as the `fetch` the AI SDK provider sends through (MOD-2 to MOD-5). */
export class GuardedTransportClient {
  constructor(
    private readonly bounds: TransportBounds,
    private readonly provider: ProviderEndpoint,
  ) {}

  get supplier(): ProviderEndpoint['supplier'] {
    return this.provider.supplier;
  }

  /** The provider settings the SDK needs; the key is for the provider's own `Authorization` header only. */
  providerSettings(): { readonly baseURL: string; readonly apiKey: string } {
    return { baseURL: this.bounds.baseURL, apiKey: this.provider.apiKey };
  }

  async findGeneration(
    generationId: string,
    signal: AbortSignal,
  ): Promise<Response | undefined> {
    return await this.provider.findGeneration(generationId, signal);
  }

  buildFetch(ctx: SendContext): typeof fetch {
    return async (input, init) =>
      await this.sendOnce(ctx, new Request(input, init));
  }

  private async sendOnce(
    ctx: SendContext,
    request: Request,
  ): Promise<Response> {
    const wire = await this.readPinnedWire(request);
    this.takePermit(ctx, wire);
    const signal = AbortSignal.any([ctx.signal, request.signal]);
    const response = await this.provider.postWire(wire, request, signal);
    this.refuseRedirect(response);
    this.reportEffectId(ctx, response);
    this.refuseAborted(response, signal);
    return this.boundResponse(ctx, response);
  }

  private async readPinnedWire(
    request: Request,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const { baseURL, endpointPath, maxRequestBytes } = this.bounds;
    const refusal = findPinRefusal(
      request,
      toEndpointUrl(baseURL, endpointPath),
    );
    if (refusal !== undefined) {
      throw new TransportRefusedError(refusal);
    }
    const wire = new Uint8Array(await request.arrayBuffer());
    if (wire.byteLength > maxRequestBytes) {
      throw new TransportRefusedError('request_size');
    }
    return wire;
  }

  /** A capture takes the bytes and sends nothing; otherwise the permit port decides (MOD-3, MOD-43, MOD-47). */
  private takePermit(ctx: SendContext, wire: Uint8Array): void {
    if (ctx.onCapture !== undefined) {
      ctx.onCapture(wire);
      throw new WireCapturedError();
    }
    // The port may answer outside its type: only the value `true` permits, never a promise.
    const permit: unknown = ctx.consume(wire);
    if (permit !== true) {
      throw new TransportRefusedError('permit');
    }
  }

  private refuseRedirect(response: Response): void {
    if (response.status >= 300 && response.status < 400) {
      this.discard(response);
      throw new TypeError('redirect refused');
    }
  }

  private reportEffectId(ctx: SendContext, response: Response): void {
    const id = findEffectId(response.headers, this.bounds.effectIdHeaders);
    if (id !== undefined) {
      // A failing port never changes the exchange (MOD-62).
      Promise.resolve(ctx.onEffectId(id)).catch(() => {
        void 0;
      });
    }
  }

  /** A response that arrives after the abort is reported first, then refused unread. */
  private refuseAborted(response: Response, signal: AbortSignal): void {
    if (signal.aborted) {
      this.discard(response);
      throw signal.reason ?? new DOMException('aborted', 'AbortError');
    }
  }

  private discard(response: Response): void {
    if (response.body !== null) {
      // The response is refused: how its unread body ends changes nothing.
      response.body.cancel().catch(() => {
        void 0;
      });
    }
  }

  private boundResponse(ctx: SendContext, response: Response): Response {
    if (response.body === null) {
      return response;
    }
    const { maxResponseBytes } = this.bounds;
    let received = 0;
    const bounded = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          ctx.guard?.recordRawBytes(chunk.byteLength);
          if (received > maxResponseBytes) {
            controller.error(new TransportRefusedError('response_size'));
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
  }
}
