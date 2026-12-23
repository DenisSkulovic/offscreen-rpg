import type { Sent } from './http.types.js';
import type { SingleSendClient } from './single-send.client.js';

/** PIX-21 policy. */
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const TOKEN_MAX_BYTES = 16 * 1024;
const TOKEN_SECONDS = 300;
// Private output (initial_acl forbid) is read with a short-lived storage token, never the key.
const TOKEN_URL =
  'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3';

/** fal's media storage: the token exchange with the key, and the download with the token. */
export class FalMediaClient {
  constructor(
    private readonly transport: Pick<SingleSendClient, 'sendOnce'>,
    private readonly credentials: string,
  ) {}

  requestReadToken(signal: AbortSignal | undefined): Promise<Sent> {
    return this.transport.sendOnce({
      method: 'POST',
      url: TOKEN_URL,
      headers: {
        authorization: `Key ${this.credentials}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ expiration_seconds: TOKEN_SECONDS }),
      maxBytes: TOKEN_MAX_BYTES,
      signal,
    });
  }

  download(
    url: string,
    token: string,
    signal: AbortSignal | undefined,
  ): Promise<Sent> {
    return this.transport.sendOnce({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${token}` },
      maxBytes: IMAGE_MAX_BYTES,
      signal,
    });
  }
}
