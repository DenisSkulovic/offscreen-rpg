import 'server-only';

import { headers } from 'next/headers';
import { resolveApiInternalUrl } from '../config/api-internal-url';
import { SessionBackendError } from './session';

/** What a package's server loader needs from the host to read for this request. */
export async function apiRequest(): Promise<{
  apiOrigin: string;
  cookie: string;
}> {
  const apiOrigin = resolveApiInternalUrl(
    process.env.API_INTERNAL_URL,
    process.env.NODE_ENV,
  );
  if (!apiOrigin) {
    throw new SessionBackendError();
  }
  return { apiOrigin, cookie: (await headers()).get('cookie') ?? '' };
}
