import 'server-only';
import {
  d08Path,
  decodeD08Response,
  type D08Outcome,
  type D08ReadRoute,
} from '@/src/features/developer-tools/d08-fixture/protocol';
import { readD08WebBinding } from './d08-profile';
import {
  NestAbortedError,
  NestProtocolError,
  NestTransientError,
} from './nest-errors';
import type { ServerRequestContext } from './nest-reader';

const TIMEOUT_MS = 5000;
const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$/;

/** Selected D08 binding from the compiled artifact profile and runtime env, or null. */
export function selectedD08Binding() {
  return readD08WebBinding(
    process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE,
    process.env,
  );
}

/**
 * Explicit GET of one literal D08 fixture target at the derived Service origin (WEB-CONSTRUCTION W3).
 * Player purpose and exact tag only; cookie and owner snapshot from the request context. No retry,
 * no fallback, no arbitrary path or origin, never the generic `nestFetch` alias. Caller abort throws
 * `NestAbortedError`; deadline or network failure yields `unavailable`.
 */
export async function readD08Fixture(
  ctx: ServerRequestContext,
  route: D08ReadRoute,
  signal?: AbortSignal,
): Promise<D08Outcome> {
  if (ctx.purpose !== 'player' || !PLAYER_TAG.test(ctx.ownerTag)) {
    throw new NestProtocolError('D08 fixture requires a player owner');
  }
  const binding = selectedD08Binding();
  if (binding === null) {
    throw new NestTransientError(0, 'D08 fixture binding unavailable');
  }
  const path = route === 'alpha' || route === 'beta' ? d08Path(route) : null;
  if (path === null) throw new NestProtocolError('Invalid D08 route');

  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
  try {
    const response = await fetch(`${binding.origin}${path}`, {
      method: 'GET',
      headers: { cookie: ctx.cookie, 'x-offscreen-owner': ctx.ownerTag },
      cache: 'no-store',
      redirect: 'error',
      signal: combined,
    });
    return await decodeD08Response(response, route, ctx.ownerTag, combined);
  } catch {
    if (signal?.aborted) throw new NestAbortedError();
    return { kind: 'unavailable' };
  }
}
