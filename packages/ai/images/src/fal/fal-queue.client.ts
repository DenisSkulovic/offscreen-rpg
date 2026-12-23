import type { Sent } from './http.types.js';
import type { SingleSendClient } from './single-send.client.js';

// fal's documented queue API over plain HTTP: submit to the full endpoint id; status, result and
// cancel live under the app (`owner/alias`) only. Deleting data is on the Platform API.
const QUEUE = 'https://queue.fal.run';
const PLATFORM = 'https://api.fal.ai/v1/models/requests';
const OUTPUT_EXPIRY_SECONDS = 3600;
/** PIX-21 policy. */
const RESPONSE_MAX_BYTES = 256 * 1024;

/** PIX-23: no provider retry, no fallback endpoint, no stored payload, private expiring output. */
const SUBMIT_HEADERS = {
  'content-type': 'application/json',
  'x-fal-no-retry': '1',
  'x-app-fal-disable-fallback': 'true',
  'x-fal-store-io': '0',
  'x-fal-object-lifecycle-preference': JSON.stringify({
    expiration_duration_seconds: OUTPUT_EXPIRY_SECONDS,
    initial_acl: { default: 'forbid' },
  }),
};

/** One endpoint of fal's queue: each call is one physical request with the key (PIX-7). */
export class FalQueueClient {
  private readonly model: string;
  private readonly authorization: { readonly authorization: string };
  private readonly requests: string;

  constructor(
    private readonly transport: Pick<SingleSendClient, 'sendOnce'>,
    endpoint: { readonly model: string; readonly credentials: string },
  ) {
    this.model = endpoint.model;
    this.authorization = { authorization: `Key ${endpoint.credentials}` };
    this.requests = `${QUEUE}/${endpoint.model.split('/').slice(0, 2).join('/')}/requests`;
  }

  submit(body: string, signal: AbortSignal | undefined): Promise<Sent> {
    return this.transport.sendOnce({
      method: 'POST',
      url: `${QUEUE}/${this.model}`,
      headers: { ...this.authorization, ...SUBMIT_HEADERS },
      body,
      maxBytes: RESPONSE_MAX_BYTES,
      signal,
    });
  }

  readStatus(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<Sent> {
    return this.send('GET', `${this.requests}/${requestId}/status`, signal);
  }

  readResult(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<Sent> {
    return this.send('GET', `${this.requests}/${requestId}`, signal);
  }

  cancel(requestId: string, signal: AbortSignal | undefined): Promise<Sent> {
    return this.send('PUT', `${this.requests}/${requestId}/cancel`, signal);
  }

  deletePayloads(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<Sent> {
    return this.send('DELETE', `${PLATFORM}/${requestId}/payloads`, signal);
  }

  private send(
    method: 'GET' | 'PUT' | 'DELETE',
    url: string,
    signal: AbortSignal | undefined,
  ): Promise<Sent> {
    return this.transport.sendOnce({
      method,
      url,
      headers: this.authorization,
      maxBytes: RESPONSE_MAX_BYTES,
      signal,
    });
  }
}
