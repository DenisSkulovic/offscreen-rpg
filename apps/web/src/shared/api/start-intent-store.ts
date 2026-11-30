import { z } from 'zod';
import { paceSchema } from '@offscreen/game/time';
import { startPackageReferenceSchema } from '@offscreen/story-interface/campaign';
import { assertCurrentOwner, type OwnerCapture } from '@/src/shared/api/web-owner';

const TTL_MS = 24 * 60 * 60 * 1000;
const storagePrefix = 'offscreen:start-intent:v1';

/** Minimal Start campaign slice frozen at first submit (no secrets / prose). */
export const frozenStartCampaignSchema = z.strictObject({
  mechanics: z.boolean(),
  locked: z.boolean(),
  pace: paceSchema.optional(),
  startPackage: startPackageReferenceSchema.optional(),
});

export const frozenStartEnvelopeSchema = z.strictObject({
  version: z.literal(1),
  kind: z.literal('start'),
  viewerId: z.string().min(1),
  draftId: z.uuid(),
  storyId: z.uuid(),
  candidateId: z.uuid(),
  expectedDraftRevision: z.number().int().positive().max(2147483646),
  campaign: frozenStartCampaignSchema,
  createdAt: z.number().int().positive(),
});

export type FrozenStartEnvelope = z.infer<typeof frozenStartEnvelopeSchema>;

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

/** Unconditional key removal for this viewer's own expired/corrupt entries only. */
function removeStartKey(viewerId: string, storyId: string) {
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  sessionStorage.removeItem(storageKey(viewerId, storyId));
}

/** Read-only load; requires an active capture (no storage access for a stale owner). */
export function loadStartEnvelope(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
): FrozenStartEnvelope | null {
  assertCurrentOwner(capture);
  const parsed = frozenStartEnvelopeSchema.safeParse(
    readRaw(storageKey(viewerId, storyId)),
  );
  if (!parsed.success) {
    return null;
  }
  if (Date.now() - parsed.data.createdAt > TTL_MS) {
    removeStartKey(viewerId, storyId);
    return null;
  }
  if (parsed.data.viewerId !== viewerId || parsed.data.storyId !== storyId) {
    removeStartKey(viewerId, storyId);
    return null;
  }
  return parsed.data;
}

export function saveStartEnvelope(
  capture: OwnerCapture,
  envelope: FrozenStartEnvelope,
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

/**
 * Exact compare-remove: requires an active capture and removes the entry only
 * when the stored serialized identity equals the caller's frozen envelope.
 * A different incarnation's envelope is never deleted. Returns whether removed.
 */
export function clearStartEnvelope(
  capture: OwnerCapture,
  envelope: FrozenStartEnvelope,
): boolean {
  assertCurrentOwner(capture);
  if (typeof sessionStorage === 'undefined') {
    return false;
  }
  const key = storageKey(envelope.viewerId, envelope.storyId);
  // Compare schema-normalized serializations so key order cannot hide or fake identity.
  const stored = frozenStartEnvelopeSchema.safeParse(readRaw(key));
  const mine = frozenStartEnvelopeSchema.safeParse(envelope);
  if (
    !stored.success ||
    !mine.success ||
    JSON.stringify(stored.data) !== JSON.stringify(mine.data)
  ) {
    return false;
  }
  sessionStorage.removeItem(key);
  return true;
}

/** Reject corrupted/foreign captures without inventing a replacement body. */
export function parseStartEnvelope(raw: unknown): FrozenStartEnvelope | null {
  const parsed = frozenStartEnvelopeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
