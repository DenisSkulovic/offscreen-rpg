import type {
  AcquireOutcome,
  CallOptions,
  ProviderImage,
} from '../image-job/image-generator.types.js';
import type { FalMediaClient } from './fal-media.client.js';
import {
  readDownloadResponse,
  readTokenResponse,
  trustedMediaUrl,
} from './fal-media.rules.js';

/** Fetches one generated image from fal's private storage (PIX-13, PIX-14). */
export class FalAcquisitionService {
  constructor(private readonly media: FalMediaClient) {}

  async acquire(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
    options: CallOptions = {},
  ): Promise<AcquireOutcome> {
    const url = trustedMediaUrl(image.url);
    if (url === undefined) {
      return { kind: 'refused' };
    }
    const token = readTokenResponse(
      await this.media.requestReadToken(options.signal),
    );
    if (token === undefined) {
      return { kind: 'unavailable', reason: 'http_status' };
    }
    const sent = await this.media.download(url.href, token, options.signal);
    return readDownloadResponse(sent, expected);
  }
}
