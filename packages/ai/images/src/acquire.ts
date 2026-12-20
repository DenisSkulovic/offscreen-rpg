import { parseJson, sendOnce } from './http.js';
import { validateImage } from './image-format.js';
import type { AcquireOutcome, CallOptions, ProviderImage } from './types.js';

/** PIX-21 policy. */
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const TOKEN_MAX_BYTES = 16 * 1024;
const TOKEN_SECONDS = 300;
// Private output (initial_acl forbid) is read with a short-lived storage token, never the key.
const TOKEN_URL =
  'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3';
const TOKEN = /^[\w.~+/=-]{1,4096}$/u;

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

function signalOption(signal: AbortSignal | undefined): {
  signal?: AbortSignal;
} {
  return signal === undefined ? {} : { signal };
}

/** A storage read token for private output, exchanged from the key; undefined if refused. */
async function readToken(
  base: typeof fetch,
  credentials: string,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const sent = await sendOnce(base, {
    method: 'POST',
    url: TOKEN_URL,
    headers: {
      authorization: `Key ${credentials}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ expiration_seconds: TOKEN_SECONDS }),
    maxBytes: TOKEN_MAX_BYTES,
    ...signalOption(signal),
  });
  if (sent.kind !== 'response' || sent.status !== 200) {
    return undefined;
  }
  const body = parseJson(sent.bytes);
  const token =
    typeof body === 'object' && body !== null && 'token' in body
      ? body.token
      : undefined;
  return typeof token === 'string' && TOKEN.test(token) ? token : undefined;
}

/**
 * PIX-13, PIX-14: a GET of a trusted URL with a short-lived storage token (never the key),
 * bounded and validated.
 */
export async function acquireLive(
  live: { readonly base: typeof fetch; readonly credentials: string },
  image: ProviderImage,
  expected: { readonly width: number; readonly height: number },
  options: CallOptions = {},
): Promise<AcquireOutcome> {
  const url = trusted(image.url);
  if (url === undefined) {
    return { kind: 'refused' };
  }
  const { base } = live;
  const token = await readToken(base, live.credentials, options.signal);
  if (token === undefined) {
    return { kind: 'unavailable', reason: 'http_status' };
  }
  const sent = await sendOnce(base, {
    method: 'GET',
    url: url.href,
    headers: { authorization: `Bearer ${token}` },
    maxBytes: IMAGE_MAX_BYTES,
    ...signalOption(options.signal),
  });
  if (sent.kind === 'failed') {
    // The one bounded read that overflows is reported as malformed by sendOnce.
    return sent.reason === 'malformed'
      ? { kind: 'invalid', reason: 'too_large' }
      : { kind: 'unavailable', reason: sent.reason };
  }
  if (sent.status === 404 || sent.status === 410) {
    return { kind: 'expired' };
  }
  if (sent.status < 200 || sent.status >= 300) {
    return { kind: 'unavailable', reason: 'http_status' };
  }
  return validateImage(sent.bytes, sent.headers.get('content-type'), expected);
}
