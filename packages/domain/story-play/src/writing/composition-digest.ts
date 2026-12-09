import { z } from 'zod';
import {
  MASTRA_TOOL_VERSION,
  WORKSPACE_TOOLS_CONFIG,
} from '@offscreen/agents/composition';
import { CONTEXT_CAPS, type ExecutionDefinition } from '@offscreen/agents/turn';
import type { ConfigurationCapture } from '@offscreen/stories';
import {
  canonicalIntentJson,
  sha256Hex,
  type JsonValue,
} from '../commands/intent.js';
import { writerToolDefinition } from './admission-tools.js';
import { WRITER_POLICY, type WriterPurpose } from './policy.js';
import type { WriterAdmissionPolicy } from './route-policy.js';
import { WRITER_EXECUTION } from './run.js';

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
  return sha256Hex(canonicalIntentJson(normalized(input)));
}

/** The validated configuration with its skills in a fixed order. */
function normalized(input: Composition): Composition {
  const composition = compositionSchema.parse(input);
  return {
    ...composition,
    skillVersionIds: [...composition.skillVersionIds].sort(),
  };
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

/**
 * What the writer actually runs under: the pinned tool implementation, and its turn, tool and
 * at-hand policy, the Workflow and step bounds, the resolved context ceilings and the workspace
 * tool configuration.
 */
export const WRITER_RUNTIME = Object.freeze({
  implementation: MASTRA_TOOL_VERSION,
  policy: Object.freeze({
    writer: WRITER_POLICY,
    execution: WRITER_EXECUTION,
    context: Object.freeze({ ...CONTEXT_CAPS, ...WRITER_POLICY.caps }),
    workspaceTools: WORKSPACE_TOOLS_CONFIG,
  }),
});
export type WriterRuntime = Readonly<{
  implementation: string;
  policy: typeof WRITER_RUNTIME.policy;
}>;

/** The running identity: the runtime with the tools, terminal and limits. */
function runningIdentity(tools: ExecutionDefinition, runtime: WriterRuntime) {
  return {
    implementation: runtime.implementation,
    policy: runtime.policy as unknown as JsonValue,
    tools: tools.tools,
    terminal: tools.terminal,
    limits: tools.limits,
  };
}

const DOMAIN = 'offscreen.story-play.writer-composition.v2';

/**
 * The composition digest of an admission (DUR section 6): the captured configuration and the
 * running identity. A changed profile revision, skill set, route, cap, tool, terminal,
 * execution bound or pinned implementation changes it.
 */
function currentDigest(
  configuration: Composition,
  tools: ExecutionDefinition,
  runtime: WriterRuntime,
): string {
  return sha256Hex(
    canonicalIntentJson({
      domain: DOMAIN,
      configuration: normalized(configuration),
      ...runningIdentity(tools, runtime),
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
    WRITER_RUNTIME,
  );
}

/**
 * The running identity every legacy admission was written under, frozen from the reviewed
 * baseline `c359f5b92` (tools identical from `f0735c020`): SHA-256 of the canonical
 * `{implementation, policy, tools, terminal, limits}`. Never computed from the running code.
 *
 * Legacy admissions predate AGT-A01-01 and their digest binds only the configuration. This
 * path, with `compositionDigest`, goes once no pre-A01 admission can still bind, retry or
 * open: every one is closed, sealed or no longer retryable.
 */
const LEGACY_IDENTITY: Readonly<
  Record<WriterPurpose, Readonly<{ none: string; skills: string }>>
> = Object.freeze({
  initialization: {
    none: '0c28025d0803e5c4261701ff0c0838a345f915a68bf6efea0efebbb11dc31536',
    skills: '4914aa73db58f47a9907376f428bf3dc5a237d500e3ba449b6df319dbeab11f6',
  },
  opening: {
    none: 'dc0d81e4d4465e561f371755e81a823279e653dee83c1a60beb2bc1b8dd08047',
    skills: '8ef8b4627491c5986f80c755342ca2e6d726dc0fbdb3128af17ff360212e4ef6',
  },
  continuation: {
    none: 'dc0d81e4d4465e561f371755e81a823279e653dee83c1a60beb2bc1b8dd08047',
    skills: '8ef8b4627491c5986f80c755342ca2e6d726dc0fbdb3128af17ff360212e4ef6',
  },
});

/**
 * Whether `tools` and `runtime`, what the writer actually runs, are what the admission was
 * granted. A current admission must match its digest exactly. A legacy admission must match its
 * configuration digest exactly and run exactly the frozen baseline identity: this keeps the
 * legacy contract and checks the running tools, but it is not proof of the original ones.
 */
export function compositionMatches({
  stored,
  policy,
  purpose,
  capture,
  tools,
  runtime,
}: {
  readonly stored: string | null;
  readonly policy: WriterAdmissionPolicy;
  readonly purpose: WriterPurpose;
  readonly capture: Capture;
  readonly tools: ExecutionDefinition;
  readonly runtime: WriterRuntime;
}): boolean {
  if (stored === null) {
    return false;
  }
  const configuration = configurationOf(policy, purpose, capture);
  if (stored === currentDigest(configuration, tools, runtime)) {
    return true;
  }
  const legacy =
    LEGACY_IDENTITY[purpose][withSkills(capture) ? 'skills' : 'none'];
  return (
    stored === compositionDigest(configuration) &&
    sha256Hex(canonicalIntentJson(runningIdentity(tools, runtime))) === legacy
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
    runtime: WRITER_RUNTIME,
  });
}
