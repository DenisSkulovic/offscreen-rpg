import type { AcquireOutcome } from '../image-job/image-generator.types.js';
import { validateImage } from '../image-job/image-format.rules.js';
import { parseJson } from './http-body.mapper.js';
import type { Sent } from './http.types.js';

const TOKEN = /^[\w.~+/=-]{1,4096}$/u;

/** PIX-13: only fal's media host and its subdomains, over https, on the default port. */
export function trustedMediaUrl(raw: string): URL | undefined {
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

/** The storage read token of an exchange's answer; undefined if refused. */
export function readTokenResponse(sent: Sent): string | undefined {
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

/** PIX-14: what one download gave. */
export function readDownloadResponse(
  sent: Sent,
  expected: { readonly width: number; readonly height: number },
): AcquireOutcome {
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
