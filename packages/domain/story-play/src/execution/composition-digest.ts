import { z } from 'zod';
import { canonicalIntentJson, sha256Hex } from '../admission/intent.js';

const identifier = z.string().min(1).max(256);
const bound = z.int().min(1);

const compositionSchema = z.strictObject({
  profileRevisionId: identifier,
  skillVersionIds: z.array(identifier).max(256),
  toolBindingVersion: identifier,
  writerPolicyVersion: identifier,
  routeId: identifier,
  routeVersion: identifier,
  /** The bounds of one admitted attempt; money is a decimal string. */
  caps: z.strictObject({
    capMicrousd: z.string().regex(/^[1-9][0-9]{0,18}$/),
    maxSteps: bound,
    maxPhysicalDispatches: bound,
  }),
});
export type Composition = z.infer<typeof compositionSchema>;

/**
 * The manifest integrity digest of an admission (DUR section 6): recomputed before a Run
 * is bound, so a changed profile revision, skill set, tool binding, policy, route or cap
 * is refused. Skill order is not part of the composition.
 */
export function compositionDigest(input: Composition): string {
  const composition = compositionSchema.parse(input);
  return sha256Hex(
    canonicalIntentJson({
      ...composition,
      skillVersionIds: [...composition.skillVersionIds].sort(),
    }),
  );
}
