import { createHash } from 'node:crypto';
import type { Actor } from '@offscreen/document-collections';

/**
 * Domain-separation labels. The managed collection's creation identity is
 * `(creator, operationId)` in the document-collections namespace, the same one an
 * ordinary `createCollection` by this actor uses. Its operation id is therefore
 * derived under its own label so no client-chosen id can occupy it, and so it
 * can never equal the story id or an ordinary collection operation id.
 */
export const STORY_ID_LABEL = 'offscreen.stories.story-id.v1';
export const MANAGED_COLLECTION_OPERATION_LABEL =
  'offscreen.stories.managed-collection-operation.v1';

/** UUIDv5-style: SHA-256 over label, actor and client key (length-prefixed), truncated. */
export function deriveId(label: string, actor: Actor, key: string): string {
  const hash = createHash('sha256');
  for (const part of [label, actor.userId, key]) {
    hash
      .update(String(Buffer.byteLength(part)))
      .update(':')
      .update(part, 'utf8');
  }
  const bytes = hash.digest().subarray(0, 16);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const deriveStoryId = (actor: Actor, key: string): string =>
  deriveId(STORY_ID_LABEL, actor, key);
export const deriveManagedCollectionOperationId = (
  actor: Actor,
  key: string,
): string => deriveId(MANAGED_COLLECTION_OPERATION_LABEL, actor, key);

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const entries = Object.entries(value)
    .filter(([, member]) => member !== undefined)
    .sort(([a], [b]) => {
      if (a === b) {
        return 0;
      }
      return a < b ? -1 : 1;
    });
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** Canonical intent text of an operation (sorted keys), scoped by action and actor. */
export function requestIntent(
  action: 'create-story' | 'save-configuration',
  actor: Actor,
  input: unknown,
): string {
  return canonicalJson({ v: 2, action, actor: actor.userId, input });
}

export const intentDigest = (intent: string): string =>
  createHash('sha256').update(intent, 'utf8').digest('hex');

/** Digest of the canonical intent: the replay fast path; intent equality is authoritative. */
export const requestDigest = (
  action: 'create-story' | 'save-configuration',
  actor: Actor,
  input: unknown,
): string => intentDigest(requestIntent(action, actor, input));
