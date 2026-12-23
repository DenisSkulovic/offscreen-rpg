import type { SendRequest, Sent } from './http.types.js';

/** PIX-22 policy. */
const CALL_DEADLINE_MS = 30_000;

/** The one way a request leaves this package. */
export class SingleSendClient {
  constructor(private readonly base: typeof fetch) {}

  /**
   * Exactly one physical request: no retry, no redirect followed, ended by the caller's signal or
   * the call deadline, its body read within its bound (PIX-7, PIX-21, PIX-22). A redirect is
   * returned as its status, never followed.
   */
  async sendOnce(request: SendRequest): Promise<Sent> {
    const deadline = AbortSignal.timeout(CALL_DEADLINE_MS);
    const signal =
      request.signal === undefined
        ? deadline
        : AbortSignal.any([request.signal, deadline]);
    const ended = (): Sent => {
      if (!signal.aborted) {
        return { kind: 'failed', reason: 'transport' };
      }
      return {
        kind: 'failed',
        reason: request.signal?.aborted === true ? 'aborted' : 'deadline',
      };
    };
    let response: Response;
    try {
      // Called unbound, as the platform's fetch expects.
      const { base } = this;
      response = await base(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body === undefined ? {} : { body: request.body }),
        signal,
        redirect: 'manual',
      });
    } catch {
      return ended();
    }
    try {
      const bytes = await this.readBounded(response, request.maxBytes);
      return bytes === 'too_large'
        ? { kind: 'failed', reason: 'malformed' }
        : {
            kind: 'response',
            status: response.status,
            headers: response.headers,
            bytes,
          };
    } catch {
      return ended();
    }
  }

  /** Reads a body up to `maxBytes`; past it, cancels the body and returns `too_large`. */
  private async readBounded(
    response: Response,
    maxBytes: number,
  ): Promise<Uint8Array | 'too_large'> {
    const declared = Number(
      response.headers.get('content-length') ?? Number.NaN,
    );
    if (declared > maxBytes) {
      await response.body?.cancel();
      return 'too_large';
    }
    if (response.body === null) {
      return new Uint8Array();
    }
    const reader: ReadableStreamDefaultReader<Uint8Array> =
      response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return 'too_large';
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
}
