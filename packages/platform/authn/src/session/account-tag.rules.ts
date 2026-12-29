import { createHmac, hkdfSync } from 'node:crypto';

/**
 * The key of every account tag under this secret, apart from that of the owner tags, so that
 * neither can ever stand for the other.
 */
export function deriveAccountTagKey(secret: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', secret, '', 'offscreen.account-tag.v1', 32),
  );
}

/** The same for every session of one user. It recognises an account and proves nothing. */
export function deriveAccountTag(key: Buffer, userId: string): string {
  const digest = createHmac('sha256', key)
    .update(`v1|account|${userId}`)
    .digest('hex');
  return `v1.account.${digest}`;
}
