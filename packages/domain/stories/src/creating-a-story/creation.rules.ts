import { z } from 'zod';
import { canonicalJson } from '../receipts/identity.rules.js';

/** A creation request as the caller made it. Omitting the request asks only whether the key was used. */
export interface CreationRequest {
  readonly title: string;
  readonly profile: unknown;
  readonly direction: string;
  readonly references: readonly string[];
  readonly storytellerPrompt?: string | undefined;
}

const storedIntentSchema = z.object({
  v: z.literal(2),
  input: z.object({
    title: z.unknown(),
    profile: z.unknown(),
    direction: z.unknown(),
    references: z.unknown(),
    storytellerPrompt: z.unknown().optional(),
  }),
});

const same = (given: unknown, kept: unknown): boolean =>
  canonicalJson(given) === canonicalJson(kept);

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
    same(request.storytellerPrompt, stored.storytellerPrompt)
  );
}
