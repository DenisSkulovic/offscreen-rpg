import { callSignal, readBounded } from './bounded-body.js';
import { CALL_DEADLINE_MS } from './guarded-fetch.js';
import { validateImage } from './image-format.js';
import type { AcquireOutcome, CallOptions, ProviderImage } from './types.js';

/** PIX-21 policy. */
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** PIX-13: only fal's media host and its subdomains, over https, on the default port. */
function trusted(raw: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const host = url.hostname;
  const falMedia = host === 'fal.media' || host.endsWith('.fal.media');
  const plain = url.username === '' && url.password === '' && url.port === '';
  return url.protocol === 'https:' && falMedia && plain ? url : undefined;
}

/** PIX-13, PIX-14: one credential-free GET of a trusted URL, bounded and validated. */
export async function acquireLive(
  base: typeof fetch,
  image: ProviderImage,
  expected: { readonly width: number; readonly height: number },
  options: CallOptions = {},
): Promise<AcquireOutcome> {
  const url = trusted(image.url);
  if (url === undefined) {
    return { kind: 'refused' };
  }
  const call = callSignal(options.signal, CALL_DEADLINE_MS);
  try {
    const response = await base(url.href, {
      method: 'GET',
      redirect: 'manual',
      signal: call.signal,
    });
    if (response.status === 404 || response.status === 410) {
      await response.body?.cancel();
      return { kind: 'expired' };
    }
    if (!response.ok) {
      await response.body?.cancel();
      return { kind: 'unavailable', reason: 'http_status' };
    }
    const bytes = await readBounded(response, IMAGE_MAX_BYTES);
    if (bytes === 'too_large') {
      return { kind: 'invalid', reason: 'too_large' };
    }
    return validateImage(bytes, response.headers.get('content-type'), expected);
  } catch {
    return {
      kind: 'unavailable',
      reason: call.signal.aborted ? call.why() : 'transport',
    };
  }
}
