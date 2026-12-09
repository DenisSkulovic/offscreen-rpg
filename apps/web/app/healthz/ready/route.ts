import { resolveApiInternalUrl } from '../../../src/config/api-internal-url';

export const dynamic = 'force-dynamic';

/** Ready iff the API binding is valid. 503 only for an invalid binding; no API probe. */
export function GET(): Response {
  const bound = resolveApiInternalUrl(
    process.env.API_INTERNAL_URL,
    process.env.NODE_ENV,
  );
  const headers = { 'cache-control': 'no-store' };
  if (!bound) {
    return Response.json({ status: 'unready' }, { status: 503, headers });
  }
  return Response.json({ status: 'ready' }, { headers });
}
