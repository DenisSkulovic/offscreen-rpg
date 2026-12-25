import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

import { OWNER_TAG_PATTERN } from '../schemas/current-user.schema.js';

export interface TaggedSession {
  readonly userId: string;
  readonly sessionId: string;
}

export type OwnerTagRefusal = 'missing' | 'malformed' | 'changed';

export const OWNER_TAG_HEADER = 'x-offscreen-owner';

/** The key of every tag under this secret. Derived once for each instance. */
export function deriveOwnerTagKey(secret: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', secret, '', 'offscreen.owner-tag.v1', 32),
  );
}

export function deriveOwnerTag(
  key: Buffer,
  { userId, sessionId }: TaggedSession,
): string {
  const digest = createHmac('sha256', key)
    .update(`v1|player|${userId}|${sessionId}`)
    .digest('hex');
  return `v1.player.${digest}`;
}

/** Judges the tags a caller sent against the one of the verified session. */
export function checkOwnerTag(
  sent: readonly string[],
  expected: string,
): OwnerTagRefusal | undefined {
  const [tag, ...others] = sent;
  if (tag === undefined) {
    return 'missing';
  }
  if (others.length > 0 || !OWNER_TAG_PATTERN.test(tag)) {
    return 'malformed';
  }
  return isSameTag(tag, expected) ? undefined : 'changed';
}

function isSameTag(tag: string, expected: string): boolean {
  const actual = Buffer.from(tag);
  const wanted = Buffer.from(expected);
  // The comparison itself throws on buffers of different lengths.
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}
