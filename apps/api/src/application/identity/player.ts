import { UnauthorizedException } from '@nestjs/common';
import type { Auth } from '../../modules/auth/auth.js';
import { resolveNativePlayerProof } from '../../modules/auth/native-player-proof.js';
import { webOwnerTagsEqual } from '../../modules/auth/web-owner-tag.js';

/** Structural credential; 01's FixtureContext satisfies it without an import. */
type D08Credential = Readonly<{
  cookie: string | null;
  peerIp: string;
  expectedTag: string;
}>;

export type D08PlayerResult =
  | {
      readonly kind: 'admitted';
      readonly accountId: string;
      readonly ownerTag: string;
    }
  | {
      readonly kind: 'refused';
      readonly code:
        'unauthenticated' | 'web_unavailable' | 'web_owner_changed';
    };

const unavailable: D08PlayerResult = {
  kind: 'refused',
  code: 'web_unavailable',
};

function isUnauthorized(error: unknown): boolean {
  if (error instanceof UnauthorizedException) return true;
  const e = error as { getStatus?: () => unknown } | null;
  try {
    return typeof e?.getStatus === 'function' && e.getStatus() === 401;
  } catch {
    return false;
  }
}

/**
 * Resolve the D08 player from one detached cookie pair and the trusted peer IP
 * through the extracted native helper (exactly one call). No legacy proof path,
 * no caller-supplied account; the result carries no secret or session id.
 */
export async function resolveD08Player(
  auth: Auth,
  ctx: D08Credential,
  secret: string,
): Promise<D08PlayerResult> {
  if (ctx.cookie === null) return { kind: 'refused', code: 'unauthenticated' };
  try {
    const headers = new Headers();
    headers.set('cookie', ctx.cookie);
    headers.set('x-offscreen-client-ip', ctx.peerIp);
    const proof = await resolveNativePlayerProof(auth, headers, secret);
    if (!webOwnerTagsEqual(ctx.expectedTag, proof.ownerTag)) {
      return { kind: 'refused', code: 'web_owner_changed' };
    }
    return {
      kind: 'admitted',
      accountId: proof.user.id,
      ownerTag: proof.ownerTag,
    };
  } catch (error) {
    if (isUnauthorized(error))
      return { kind: 'refused', code: 'unauthenticated' };
    return unavailable;
  }
}
