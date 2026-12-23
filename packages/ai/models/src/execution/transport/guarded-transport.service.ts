// The closed transport of one provider exchange. `fetchFor(ctx)` returns a `fetch` for the AI SDK provider: before any
// I/O it pins the URL and method, bounds the request, offers the exact bytes to the caller's synchronous permit port and
// sends nothing when refused. It never follows a redirect, bounds the response and reports the provider effect id off
// the consumer path.
import { EffectIdPort } from './effect-id.state.js';
import { TransportRefused, WireCaptured } from './transport.errors.js';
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

export class GuardedTransportService {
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

  readGeneration(
    generationId: string,
    signal: AbortSignal,
  ): Promise<Response> | undefined {
    return this.provider.readGeneration(generationId, signal);
  }

  fetchFor(ctx: SendContext): typeof fetch {
    return (input, init) => this.sendOnce(ctx, new Request(input, init));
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
      throw new TransportRefused(refusal);
    }
    const wire = new Uint8Array(await request.arrayBuffer());
    if (wire.byteLength > maxRequestBytes) {
      throw new TransportRefused('request-size');
    }
    return wire;
  }

  /** MOD-3: a capture stores the bytes and sends nothing; otherwise the permit port decides. */
  private takePermit(ctx: SendContext, wire: Uint8Array): void {
    if (ctx.capture !== undefined) {
      ctx.capture.bytes = wire;
      throw new WireCaptured();
    }
    if (!ctx.consume(wire)) {
      throw new TransportRefused('permit');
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
      new EffectIdPort(ctx.onEffectId).report(id);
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
      void response.body.cancel().catch(() => undefined);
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
  }
}
