import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { creativeSettingsInputSchema } from '../schemas.js';
import { storyMember } from '../db/tables.js';
import { canonicalJson } from './identity.js';
import { findReceipt } from './receipts.js';
import { actorSchema, keySchema } from './schemas.js';

/** A creation request as the caller made it. Omitting the request asks only whether the key was used. */
export interface CreationRequest {
  readonly title: string;
  readonly profile: unknown;
  readonly direction: string;
  readonly references: readonly string[];
  readonly creativeSettings: unknown;
}

export type CreationRead =
  | { readonly kind: 'replayed'; readonly storyId: string }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'none' };

const storedIntentSchema = z.object({
  v: z.literal(2),
  input: z.object({
    title: z.unknown(),
    profile: z.unknown(),
    direction: z.unknown(),
    references: z.unknown(),
    creativeSettings: z.unknown(),
  }),
});

const NONE: CreationRead = { kind: 'none' };

const same = (given: unknown, kept: unknown): boolean =>
  canonicalJson(given) === canonicalJson(kept);

/** The caller's settings, read as a creation reads them. */
function sameSettings(given: unknown, kept: unknown): boolean {
  const parsed = creativeSettingsInputSchema.safeParse(given);
  return parsed.success && same(parsed.data, kept);
}

export function agrees(request: CreationRequest, intent: string): boolean {
  // An intent of another version never agrees.
  const parsed = storedIntentSchema.safeParse(JSON.parse(intent));
  if (!parsed.success) {
    return false;
  }
  const stored = parsed.data.input;
  return (
    same(request.title, stored.title) &&
    same(request.profile, stored.profile) &&
    same(request.direction, stored.direction) &&
    same(request.references, stored.references) &&
    sameSettings(request.creativeSettings, stored.creativeSettings)
  );
}

/**
 * STY-4: whether the actor's creation under `key` exists and agrees with `request`. It writes
 * nothing and resolves nothing. A removed member, an invalid key and an unused key are `none`.
 */
export async function readCreation(
  tx: Tx,
  actor: Actor,
  key: string,
  request?: CreationRequest,
): Promise<CreationRead> {
  if (
    !actorSchema.safeParse(actor).success ||
    !keySchema.safeParse(key).success
  ) {
    return NONE;
  }
  const receipt = await findReceipt(tx, actor, 'create-story', key);
  if (!receipt?.storyId) {
    return NONE;
  }
  const [member] = await tx
    .select({ id: storyMember.id })
    .from(storyMember)
    .where(
      and(
        eq(storyMember.storyId, receipt.storyId),
        eq(storyMember.userId, actor.userId),
      ),
    );
  if (!member) {
    return NONE;
  }
  return request === undefined || agrees(request, receipt.intent)
    ? { kind: 'replayed', storyId: receipt.storyId }
    : { kind: 'conflict' };
}
