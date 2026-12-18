import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { creativeSettingsInputSchema } from '../schemas.js';
import { storyMember } from '../db/tables.js';
import { canonicalJson } from './identity.js';
import { findReceipt } from './receipts.js';
import { actorSchema, keySchema, type OriginPin } from './schemas.js';

/**
 * A creation request in one of its two complete shapes. A prepared start's title, direction and
 * profile are functions of its pin, so the pin and the customization (absent stays absent) are all
 * it has. Omitting the request asks only whether the key was used.
 */
export type CreationRequest =
  | {
      readonly kind: 'prompt';
      readonly title: string;
      readonly profile: unknown;
      readonly direction: string;
      readonly references: readonly string[];
      readonly creativeSettings: unknown;
      /** The pin of a template origin, when the story came from one. */
      readonly template?: OriginPin;
    }
  | {
      readonly kind: 'prepared';
      readonly pin: OriginPin;
      readonly creativeSettings?: unknown;
    };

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
    creativeSettings: z.unknown().optional(),
    origin: z.object({ kind: z.string(), pin: z.unknown() }).nullable(),
  }),
});

const NONE: CreationRead = { kind: 'none' };

const same = (given: unknown, kept: unknown): boolean =>
  canonicalJson(given) === canonicalJson(kept);

/** The caller's settings are compared as sent: absent only equals absent. Read as a creation reads them. */
function sameSettings(given: unknown, kept: unknown): boolean {
  if (given === undefined || kept === undefined) {
    return given === kept;
  }
  const parsed = creativeSettingsInputSchema.safeParse(given);
  return parsed.success && same(parsed.data, kept);
}

type Stored = z.infer<typeof storedIntentSchema>['input'];

function agreesPrompt(
  request: Extract<CreationRequest, { kind: 'prompt' }>,
  stored: Stored,
): boolean {
  const origin = stored.origin;
  const sameOrigin =
    request.template === undefined
      ? origin === null
      : origin?.kind === 'template' && same(request.template, origin.pin);
  return (
    sameOrigin &&
    same(request.title, stored.title) &&
    same(request.profile, stored.profile) &&
    same(request.direction, stored.direction) &&
    same(request.references, stored.references) &&
    sameSettings(request.creativeSettings, stored.creativeSettings)
  );
}

function agreesPrepared(
  request: Extract<CreationRequest, { kind: 'prepared' }>,
  stored: Stored,
): boolean {
  const { origin } = stored;
  if (origin?.kind !== 'prepared' || !same(request.pin, origin.pin)) {
    return false;
  }
  return sameSettings(request.creativeSettings, stored.creativeSettings);
}

export function agrees(request: CreationRequest, intent: string): boolean {
  // An intent of another version never agrees.
  const parsed = storedIntentSchema.safeParse(JSON.parse(intent));
  if (!parsed.success) {
    return false;
  }
  const stored = parsed.data.input;
  return request.kind === 'prompt'
    ? agreesPrompt(request, stored)
    : agreesPrepared(request, stored);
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
