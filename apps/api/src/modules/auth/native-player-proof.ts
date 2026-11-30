import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Auth } from './auth.js';
import type { PlayerProof } from './identity.js';
import { derivePlayerOwnerTag } from './web-owner-tag.js';

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * API-internal actual native proof for guarded web v1 admission. Observational:
 * refresh and cookie cache disabled. Callers construct the Headers.
 */
export async function resolveNativePlayerProof(
  auth: Auth,
  headers: Headers,
  secret: string,
): Promise<PlayerProof> {
  const session = await auth.api
    .getSession({
      headers,
      query: { disableRefresh: true, disableCookieCache: true },
    })
    .catch(() => {
      throw new ServiceUnavailableException('Identity service unavailable');
    });
  if (!session) throw new UnauthorizedException();
  const user = (session as { user?: Record<string, unknown> }).user;
  const native = (session as { session?: Record<string, unknown> }).session;
  if (
    !user ||
    !native ||
    !nonEmptyString(user.id) ||
    !nonEmptyString(user.name) ||
    !nonEmptyString(user.email) ||
    !nonEmptyString(native.id)
  ) {
    throw new ServiceUnavailableException('Identity service unavailable');
  }
  let ownerTag: string;
  try {
    ownerTag = derivePlayerOwnerTag(secret, {
      userId: user.id,
      sessionId: native.id,
    });
  } catch {
    throw new ServiceUnavailableException('Identity service unavailable');
  }
  return {
    user: { id: user.id, name: user.name, email: user.email },
    sessionId: native.id,
    sessionCreatedAt: native.createdAt,
    ownerTag,
  };
}
