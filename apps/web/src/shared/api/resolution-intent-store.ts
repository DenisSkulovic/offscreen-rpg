import { z } from 'zod';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

const TTL_MS = 24 * 60 * 60 * 1000;
const storagePrefix = 'offscreen:resolution-intent:v1';

export const frozenResolutionEnvelopeSchema = z.strictObject({
  version: z.literal(1),
  kind: z.literal('resolution'),
  viewerId: z.string().min(1),
  storyId: z.uuid(),
  operationId: z.uuid(),
  endpoint: z.string().min(1),
  body: z.strictObject({
    expectedRevision: z.number().int().positive(),
    submission: z.unknown(),
  }),
  requestDigest: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.number().int().positive(),
});

export type FrozenResolutionEnvelope = z.infer<
  typeof frozenResolutionEnvelopeSchema
>;

function storageKey(viewerId: string, storyId: string) {
  return `${storagePrefix}:${viewerId}:${storyId}`;
}

function readRaw(key: string): unknown {
  if (typeof sessionStorage === 'undefined') {
    return null;
  }
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Every storage operation requires the exact active capture and asserts it
 * synchronously immediately before touching storage (NEXT-E1 INTERFACES F).
 */
export function loadResolutionEnvelope(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
): FrozenResolutionEnvelope | null {
  assertCurrentOwner(capture);
  const key = storageKey(viewerId, storyId);
  const parsed = frozenResolutionEnvelopeSchema.safeParse(readRaw(key));
  if (!parsed.success) {
    return null;
  }
  if (
    Date.now() - parsed.data.createdAt > TTL_MS ||
    parsed.data.viewerId !== viewerId ||
    parsed.data.storyId !== storyId
  ) {
    removeIfSame(key, parsed.data);
    return null;
  }
  return parsed.data;
}

export function saveResolutionEnvelope(
  capture: OwnerCapture,
  envelope: FrozenResolutionEnvelope,
) {
  assertCurrentOwner(capture);
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  sessionStorage.setItem(
    storageKey(envelope.viewerId, envelope.storyId),
    JSON.stringify(envelope),
  );
}

function sameIdentity(
  a: FrozenResolutionEnvelope,
  b: FrozenResolutionEnvelope,
) {
  return (
    a.viewerId === b.viewerId &&
    a.storyId === b.storyId &&
    a.operationId === b.operationId &&
    a.requestDigest === b.requestDigest &&
    a.endpoint === b.endpoint &&
    a.createdAt === b.createdAt &&
    JSON.stringify(a.body) === JSON.stringify(b.body)
  );
}

/** Synchronous compare-and-remove of the exact current pointer. */
function removeIfSame(key: string, expected: FrozenResolutionEnvelope) {
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  const current = frozenResolutionEnvelopeSchema.safeParse(readRaw(key));
  if (current.success && sameIdentity(current.data, expected)) {
    sessionStorage.removeItem(key);
  }
}

/**
 * Remove the pointer only while the capture is the exact active owner and the
 * stored pointer has the same operationId/hash/identity as `expected`. Another
 * operation or incarnation's pointer is never deleted. Throws
 * WebOwnerInactive when the capture is stale (nothing is removed).
 */
export function clearResolutionEnvelope(
  capture: OwnerCapture,
  expected: FrozenResolutionEnvelope,
) {
  assertCurrentOwner(capture);
  removeIfSame(storageKey(expected.viewerId, expected.storyId), expected);
}
