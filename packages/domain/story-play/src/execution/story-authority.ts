import type { OffscreenDeployment } from '../deployment.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import type { ExecutionMode } from '../schemas/selection.js';

/** The configured writer policy for each Usage lane transport. */
export type StoryPlayAuthorityByTransport = Readonly<
  Partial<Record<ExecutionMode, WriterAdmissionPolicy>>
>;

/** Deployment facts for scripted launch selection; authority lives in the transport map. */
export interface StoryPlayRuntimeContext {
  readonly deployment: OffscreenDeployment | undefined;
  /** A scripted invoker is configured for Worker Activities in development. */
  readonly scriptedRuntimeConfigured: boolean;
}

export function storyPlayRuntime(options: {
  readonly deployment?: OffscreenDeployment | undefined;
  readonly scriptedRuntimeConfigured: boolean;
}): StoryPlayRuntimeContext {
  return {
    deployment: options.deployment,
    scriptedRuntimeConfigured: options.scriptedRuntimeConfigured,
  };
}

export function requirePolicyForMode(
  authority: StoryPlayAuthorityByTransport,
  mode: ExecutionMode,
): WriterAdmissionPolicy {
  const policy = authority[mode];
  if (!policy) {
    throw new Error(`story play authority is not configured for ${mode}`);
  }
  return policy;
}

/** The pinned routes, each checked against the transport it is configured for. */
export function composeStoryPlayAuthorities(
  policies: Readonly<Partial<Record<ExecutionMode, WriterAdmissionPolicy>>>,
): StoryPlayAuthorityByTransport {
  for (const mode of ['live', 'scripted'] as const) {
    const policy = policies[mode];
    if (policy && policy.initialization.transport !== mode) {
      throw new Error(
        `policy transport ${policy.initialization.transport} does not match ${mode}`,
      );
    }
  }
  return policies;
}

export function scriptedSelectionAllowed(
  runtime: StoryPlayRuntimeContext,
): boolean {
  return (
    runtime.deployment === 'development-poc' &&
    runtime.scriptedRuntimeConfigured
  );
}
