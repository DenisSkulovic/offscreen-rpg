import { createHash } from 'node:crypto';
import { z } from 'zod';
import { MASTRA_TOOL_VERSION } from '@offscreen/agents/composition';
import type { ExecutionDefinition } from '@offscreen/agents/turn';
import type { ConfigurationCapture } from '@offscreen/stories';
import { canonicalIntentJson, sha256Hex } from '../commands/intent.js';
import { writerToolDefinition } from './admission-tools.js';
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
 * The legacy (pre-AGT-A01-01) admission digest over the configuration alone. Kept only to verify
 * admissions written before tool descriptors were bound. Skill order is not part of it.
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

type Capture = Pick<ConfigurationCapture, 'profile'>;

function configurationOf(
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: Capture,
): Composition {
  const selected = policy[purpose];
  return {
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
  };
}

const DOMAIN = 'offscreen.story-play.writer-composition.v2';

/**
 * The composition digest of an admission (DUR section 6): the captured configuration, the
 * actual tool descriptors with the pinned Mastra implementation, the terminal and the
 * ceilings. A changed profile revision, skill set, tool, policy, route or cap changes it.
 */
function currentDigest(
  configuration: Composition,
  tools: ExecutionDefinition,
): string {
  const composition = compositionSchema.parse(configuration);
  return sha256Hex(
    canonicalIntentJson({
      domain: DOMAIN,
      configuration: {
        ...composition,
        skillVersionIds: [...composition.skillVersionIds].sort(),
      },
      implementation: MASTRA_TOOL_VERSION,
      tools: tools.tools,
      terminal: tools.terminal,
      limits: tools.limits,
    }),
  );
}

const withSkills = (capture: Capture): boolean =>
  capture.profile.skillVersionIds.length > 0;

/** The composition digest of a new admission, over the tools it will run. */
export async function admissionCompositionDigest(
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: Capture,
): Promise<string> {
  return currentDigest(
    configurationOf(policy, purpose, capture),
    await writerToolDefinition(purpose, withSkills(capture)),
  );
}

/**
 * The tool definitions every legacy admission ran, frozen from the reviewed baseline (main
 * `f0735c020` through `c359f5b92`, identical throughout): SHA-256 of the validated
 * definition's JSON. Never computed from the running code.
 */
const LEGACY_TOOLS: Readonly<
  Record<WriterPurpose, Readonly<{ none: string; skills: string }>>
> = Object.freeze({
  initialization: {
    none: 'e909158b3a6c9cb63e2da0dce620fb8e61e22aea8b5fd6ca8c408e180cf6ecef',
    skills: '03e4a242372a851821ce92dea93dd3948b617389bc594d5d11f72932c5feec84',
  },
  opening: {
    none: '1ef4fd6854fdb63b7ab2c642aa26f6b0d2f8a64176cce00d9cc24c07f2898f19',
    skills: '96a56e2ebe95bf17fb3e17ddcf83cbe56cdbe8ec240ba36bbeed3336c66dc3da',
  },
  continuation: {
    none: '1ef4fd6854fdb63b7ab2c642aa26f6b0d2f8a64176cce00d9cc24c07f2898f19',
    skills: '96a56e2ebe95bf17fb3e17ddcf83cbe56cdbe8ec240ba36bbeed3336c66dc3da',
  },
});

const toolsFingerprint = (tools: ExecutionDefinition): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        tools: tools.tools,
        terminal: tools.terminal,
        limits: tools.limits,
      }),
    )
    .digest('hex');

/**
 * Whether `tools`, the writer's actual tool definition, is the one the admission was granted.
 * A current admission must match its digest exactly. A legacy admission must match its
 * configuration digest exactly and run exactly the frozen baseline tools: this keeps the
 * legacy contract and checks the running tools, but it is not proof of the original ones.
 */
export function compositionMatches({
  stored,
  policy,
  purpose,
  capture,
  tools,
}: {
  readonly stored: string | null;
  readonly policy: WriterAdmissionPolicy;
  readonly purpose: WriterPurpose;
  readonly capture: Capture;
  readonly tools: ExecutionDefinition;
}): boolean {
  if (stored === null) {
    return false;
  }
  const configuration = configurationOf(policy, purpose, capture);
  if (stored === currentDigest(configuration, tools)) {
    return true;
  }
  const legacy = LEGACY_TOOLS[purpose][withSkills(capture) ? 'skills' : 'none'];
  return (
    stored === compositionDigest(configuration) &&
    toolsFingerprint(tools) === legacy
  );
}

/** `compositionMatches` against the tools a new attempt of this admission would run. */
export async function admittedCompositionHolds(
  stored: string | null,
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: Capture,
): Promise<boolean> {
  return compositionMatches({
    stored,
    policy,
    purpose,
    capture,
    tools: await writerToolDefinition(purpose, withSkills(capture)),
  });
}
