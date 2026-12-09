import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

export const OWNER_TAG_HEADER = 'x-offscreen-owner';
export const OWNER_TAG_PATTERN = /^v1\.player\.[0-9a-f]{64}$/;

/** HKDF-SHA-256 over the Better Auth secret, empty salt, 32 bytes; derived once per auth instance. */
export function deriveOwnerTagKey(secret: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', secret, '', 'offscreen.owner-tag.v1', 32),
  );
}

/** Stable for one native session (it survives `updateAge` renewal) and different after re-login. */
export function deriveOwnerTag(
  key: Buffer,
  userId: string,
  sessionId: string,
): string {
  return `v1.player.${createHmac('sha256', key)
    .update(`v1|player|${userId}|${sessionId}`)
    .digest('hex')}`;
}

export type OwnerTagCheck = 'missing' | 'malformed' | 'changed' | 'ok';

/**
 * Compares the caller's header values with the tag derived from the verified session. More than
 * one value, or a comma-joined value, is malformed. Equal-length buffers feed `timingSafeEqual`.
 */
export function checkOwnerTag(
  headerValues: readonly string[],
  expected: string,
): OwnerTagCheck {
  if (headerValues.length === 0) {
    return 'missing';
  }
  const [value] = headerValues;
  if (headerValues.length > 1 || value === undefined) {
    return 'malformed';
  }
  if (!OWNER_TAG_PATTERN.test(value)) {
    return 'malformed';
  }
  const actual = Buffer.from(value);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
    ? 'ok'
    : 'changed';
}
