import { z } from 'zod';
import type { ConfigurationCapture } from '@offscreen/stories';
import { canonicalIntentJson, sha256Hex } from '../commands/intent.js';
import type { WriterPurpose } from './policy.js';
import type { WriterAdmissionPolicy } from './route-policy.js';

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

/** The manifest integrity digest of a generated admission over its captured configuration. */
export function admissionCompositionDigest(
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: Pick<ConfigurationCapture, 'profile'>,
): string {
  const selected = policy[purpose];
  return compositionDigest({
    profileRevisionId: capture.profile.revisionId,
    skillVersionIds: [...capture.profile.skillVersionIds],
    toolBindingVersion: selected.toolBindingVersion,
    writerPolicyVersion: selected.writerPolicyVersion,
    routeId: selected.routeId,
    routeVersion: selected.routeVersion,
    caps: {
      capMicrousd: selected.capMicrousd,
      maxSteps: selected.maxSteps,
      maxPhysicalDispatches: selected.maxPhysicalDispatches,
    },
  });
}
