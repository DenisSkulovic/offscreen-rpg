import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { creativeSettingsInputSchema } from '../schemas.js';
import { storyMember } from '../db/tables.js';
import { canonicalJson } from './identity.js';
import { findReceipt } from './receipts.js';
import { actorSchema, keySchema, type OriginPin } from './schemas.js';

/** What a caller knows of a creation request without resolving anything; a field it omits is not compared. */
export interface CreationRequest {
  readonly title?: string;
  readonly profile?: unknown;
  readonly direction?: string;
  readonly references?: readonly string[];
  readonly creativeSettings?: unknown;
  readonly origin?: OriginPin;
}

export type CreationRead =
  | { readonly kind: 'replayed'; readonly storyId: string }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'none' };

const storedIntentSchema = z.object({
  input: z.object({
    title: z.unknown(),
    profile: z.unknown(),
    direction: z.unknown(),
    references: z.unknown(),
    creativeSettings: z.unknown(),
    origin: z.object({ pin: z.unknown() }).nullable(),
  }),
});

const NONE: CreationRead = { kind: 'none' };

const sameField = (given: unknown, kept: unknown): boolean =>
  given === undefined || canonicalJson(given) === canonicalJson(kept);

/** Settings are read as a creation reads them, so defaults cannot make equal settings differ. */
function agrees(request: CreationRequest, intent: string): boolean {
  const stored = storedIntentSchema.parse(JSON.parse(intent)).input;
  const settings =
    request.creativeSettings === undefined
      ? undefined
      : creativeSettingsInputSchema.safeParse(request.creativeSettings);
  if (settings && !settings.success) {
    return false;
  }
  return [
    [request.title, stored.title],
    [request.profile, stored.profile],
    [request.direction, stored.direction],
    [request.references, stored.references],
    [settings?.data, stored.creativeSettings],
    [request.origin, stored.origin?.pin],
  ].every(([given, kept]) => sameField(given, kept));
}

/**
 * STY-4: whether the actor's creation under `key` exists and agrees with `request`. It writes
 * nothing and resolves nothing. A removed member, an invalid key and an unused key are `none`.
 */
export async function readCreation(
  tx: Tx,
  actor: Actor,
  key: string,
  request: CreationRequest = {},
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
  return agrees(request, receipt.intent)
    ? { kind: 'replayed', storyId: receipt.storyId }
    : { kind: 'conflict' };
}
