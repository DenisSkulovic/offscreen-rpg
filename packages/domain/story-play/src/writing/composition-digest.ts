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
type Composition = z.infer<typeof compositionSchema>;

/** The validated configuration with its skills in a fixed order. */
function normalized(input: Composition): Composition {
  const composition = compositionSchema.parse(input);
  return {
    ...composition,
    skillVersionIds: [...composition.skillVersionIds].sort(),
  };
}

export interface CompositionCapture {
  readonly profile: Pick<
    ConfigurationCapture['profile'],
    'revisionId' | 'skillVersionIds'
  >;
}

function configurationOf(
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: CompositionCapture,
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

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    typeof value === 'number'
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  return (
    typeof value === 'object' &&
    Object.values(value).every(
      (member) => member === undefined || isJsonValue(member),
    )
  );
}

/**
 * The policy as a JSON value. Mastra types its tool configuration as possibly holding functions;
 * the pinned configuration holds only data, and a function member would refuse here.
 */
function jsonOf(value: WriterRuntime['policy']): JsonValue {
  if (!isJsonValue(value)) {
    throw new TypeError('the writer runtime policy must be plain JSON');
  }
  return value;
}

/** The running identity: the runtime with the tools, terminal and limits. */
function runningIdentity(tools: ExecutionDefinition, runtime: WriterRuntime) {
  return {
    implementation: runtime.implementation,
    policy: jsonOf(runtime.policy),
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

const withSkills = (capture: CompositionCapture): boolean =>
  capture.profile.skillVersionIds.length > 0;

/** The composition digest of a new admission, over the tools it will run. */
export async function admissionCompositionDigest(
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: CompositionCapture,
): Promise<string> {
  return currentDigest(
    configurationOf(policy, purpose, capture),
    await writerToolDefinition(purpose, withSkills(capture)),
    WRITER_RUNTIME,
  );
}

/**
 * Whether `tools` and `runtime`, what the writer actually runs, are what the admission was
 * granted: the admission's digest must match exactly.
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
  readonly capture: CompositionCapture;
  readonly tools: ExecutionDefinition;
  readonly runtime: WriterRuntime;
}): boolean {
  return (
    stored !== null &&
    stored ===
      currentDigest(configurationOf(policy, purpose, capture), tools, runtime)
  );
}

/** `compositionMatches` against the tools a new attempt of this admission would run. */
export async function admittedCompositionHolds(
  stored: string | null,
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: CompositionCapture,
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
