import type {
  AcquireOutcome,
  CancelOutcome,
  DisposeOutcome,
  ImageProviderClient,
  PreparedImageJob,
  ProviderImage,
  ResultOutcome,
  StatusOutcome,
  SubmitOutcome,
} from '../image-job/image-generator.types.js';
import {
  readCancelResponse,
  readDisposeResponse,
} from './fal-cleanup.rules.js';
import {
  readResultResponse,
  readStatusResponse,
  readSubmitResponse,
} from './fal-job.rules.js';
import {
  readDownloadResponse,
  readTokenResponse,
  trustedMediaUrl,
} from './fal-media.rules.js';
import type { Sent } from './http.types.js';
import type { SingleSendClient } from './single-send.client.js';

// fal's documented queue API over plain HTTP: submit to the full endpoint id; status, result and
// cancel live under the app (`owner/alias`) only. Deleting data is on the Platform API.
const QUEUE = 'https://queue.fal.run';
const PLATFORM = 'https://api.fal.ai/v1/models/requests';
const OUTPUT_EXPIRY_SECONDS = 3600;
/** PIX-21 policy. */
const RESPONSE_MAX_BYTES = 256 * 1024;
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const TOKEN_MAX_BYTES = 16 * 1024;
const TOKEN_SECONDS = 300;
// Private output (initial_acl forbid) is read with a short-lived storage token, never the key.
const TOKEN_URL =
  'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3';

/** PIX-38 to PIX-41: no provider retry, no fallback endpoint, no stored payload, private expiring output. */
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

/** One fal endpoint: its queue, its Platform deletion and its private media (PIX-7). */
export class FalImageClient implements ImageProviderClient {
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

  async submit(
    job: PreparedImageJob,
    signal: AbortSignal | undefined,
  ): Promise<SubmitOutcome> {
    const sent = await this.transport.sendOnce({
      method: 'POST',
      url: `${QUEUE}/${this.model}`,
      headers: { ...this.authorization, ...SUBMIT_HEADERS },
      body: job.body,
      maxBytes: RESPONSE_MAX_BYTES,
      signal,
    });
    return readSubmitResponse(sent);
  }

  async status(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<StatusOutcome> {
    const url = `${this.requests}/${requestId}/status`;
    return readStatusResponse(await this.send('GET', url, signal), requestId);
  }

  async result(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<ResultOutcome> {
    const url = `${this.requests}/${requestId}`;
    return readResultResponse(await this.send('GET', url, signal), requestId);
  }

  async cancel(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<CancelOutcome> {
    const url = `${this.requests}/${requestId}/cancel`;
    return readCancelResponse(await this.send('PUT', url, signal));
  }

  async dispose(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<DisposeOutcome> {
    const url = `${PLATFORM}/${requestId}/payloads`;
    return readDisposeResponse(await this.send('DELETE', url, signal));
  }

  /** PIX-13, PIX-52: a trusted URL only, read with a short-lived storage token, never the key. */
  async acquire(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
    signal: AbortSignal | undefined,
  ): Promise<AcquireOutcome> {
    const url = trustedMediaUrl(image.url);
    if (url === undefined) {
      return { kind: 'refused' };
    }
    const exchange = await this.requestReadToken(signal);
    if ('reason' in exchange) {
      return { kind: 'unavailable', reason: exchange.reason };
    }
    const sent = await this.transport.sendOnce({
      method: 'GET',
      url: url.href,
      headers: { authorization: `Bearer ${exchange.token}` },
      maxBytes: IMAGE_MAX_BYTES,
      signal,
    });
    return readDownloadResponse(sent, expected);
  }

  private async requestReadToken(
    signal: AbortSignal | undefined,
  ): Promise<ReturnType<typeof readTokenResponse>> {
    const sent = await this.transport.sendOnce({
      method: 'POST',
      url: TOKEN_URL,
      headers: { ...this.authorization, 'content-type': 'application/json' },
      body: JSON.stringify({ expiration_seconds: TOKEN_SECONDS }),
      maxBytes: TOKEN_MAX_BYTES,
      signal,
    });
    return readTokenResponse(sent);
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
