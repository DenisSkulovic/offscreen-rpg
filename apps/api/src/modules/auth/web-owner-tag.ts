/**
 * Opaque web owner incarnation tag (NEXT-E1-01 T02).
 *
 * Realizes INTERFACES.md section A `web-owner-tag.ts`. Pure and inert: no
 * registration, no logging, no default secret, no cross-request cache. The tag
 * is an HMAC over the actual authority tuple and never contains identifiers.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const DOMAIN = 'offscreen.web-owner';
const VERSION = 1;

export const WEB_OWNER_PLAYER_PREFIX = 'v1.player.';
export const WEB_OWNER_STAFF_PREFIX = 'v1.staff.';

export type PlayerOwnerAuthority = Readonly<{
  userId: string;
  sessionId: string;
}>;

export type StaffOwnerAuthority = Readonly<{
  authUserId: string;
  authSessionId: string;
  adminSessionId: string;
  staffPrincipalId: string;
  accessEpoch: number;
}>;

function requireSecret(secret: string): string {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('web owner signing secret is required');
  }
  return secret;
}

function requireId(value: string, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`web owner ${field} must be a nonempty string`);
  }
  return value;
}

function sign(secret: string, tuple: readonly unknown[]): string {
  return createHmac('sha256', requireSecret(secret))
    .update(JSON.stringify(tuple), 'utf8')
    .digest('hex');
}

export function derivePlayerOwnerTag(
  secret: string,
  authority: PlayerOwnerAuthority,
): string {
  const digest = sign(secret, [
    DOMAIN,
    VERSION,
    'player',
    requireId(authority.userId, 'userId'),
    requireId(authority.sessionId, 'sessionId'),
  ]);
  return `${WEB_OWNER_PLAYER_PREFIX}${digest}`;
}

export function deriveStaffOwnerTag(
  secret: string,
  authority: StaffOwnerAuthority,
): string {
  if (!Number.isSafeInteger(authority.accessEpoch)) {
    throw new Error('web owner accessEpoch must be a safe integer');
  }
  const digest = sign(secret, [
    DOMAIN,
    VERSION,
    'staff',
    requireId(authority.authUserId, 'authUserId'),
    requireId(authority.authSessionId, 'authSessionId'),
    requireId(authority.adminSessionId, 'adminSessionId'),
    requireId(authority.staffPrincipalId, 'staffPrincipalId'),
    authority.accessEpoch,
  ]);
  return `${WEB_OWNER_STAFF_PREFIX}${digest}`;
}

/** Purpose carried by the tag prefix, or undefined when not a v1 tag. */
export function webOwnerTagPurpose(
  tag: string,
): 'player' | 'staff' | undefined {
  if (tag.startsWith(WEB_OWNER_PLAYER_PREFIX)) return 'player';
  if (tag.startsWith(WEB_OWNER_STAFF_PREFIX)) return 'staff';
  return undefined;
}

/** Constant-time equality after the length check; never logs either value. */
export function webOwnerTagsEqual(presented: string, derived: string): boolean {
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(derived, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
