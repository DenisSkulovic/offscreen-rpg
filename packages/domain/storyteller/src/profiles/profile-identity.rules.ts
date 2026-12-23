import { createHash } from 'node:crypto';
import { canonicalDigest } from '../canonical.rules.js';

export const bodySha256 = (body: string): string =>
  createHash('sha256').update(body, 'utf8').digest('hex');

/** Canonical request digest binding the action, its scope and its input. */
export const requestDigest = (
  action: string,
  scope: Record<string, unknown>,
): string => canonicalDigest({ action, ...scope });

/** Standard UUID v5 (RFC 9562) over a fixed namespace, for stable candidate root ids. */
export function uuidV5(namespace: string, name: string): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const hash = createHash('sha1')
    .update(ns)
    .update(name, 'utf8')
    .digest()
    .subarray(0, 16);
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Fixed, domain-separated namespace for profile root ids. */
export const PROFILE_ROOT_NAMESPACE = '5c1f0a3e-8b7d-5e2a-9c44-3a6d1f2b7e90';
