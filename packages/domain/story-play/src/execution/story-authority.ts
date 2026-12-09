import type { OffscreenDeployment } from '../deployment.js';
import type { StoryPlayAuthorityDeps } from '../writing/usage.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import type { ExecutionMode } from '../schemas/selection.js';
import { databaseSponsoredFunding } from './database-sponsored-funding.js';
import { readSyntheticFunding } from './synthetic-funding.js';

/** Trusted writer authority keyed by Usage lane transport. */
export type StoryPlayAuthorityByTransport = Readonly<
  Partial<Record<ExecutionMode, StoryPlayAuthorityDeps>>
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

export function authorityForMode(
  authority: StoryPlayAuthorityByTransport,
  mode: ExecutionMode,
): StoryPlayAuthorityDeps | undefined {
  return authority[mode];
}

export function requireAuthorityForMode(
  authority: StoryPlayAuthorityByTransport,
  mode: ExecutionMode,
): StoryPlayAuthorityDeps {
  const deps = authorityForMode(authority, mode);
  if (!deps) {
    throw new Error(`story play authority is not configured for ${mode}`);
  }
  return deps;
}

function composeOneStoryPlayAuthority(
  env: Record<string, string | undefined>,
  policy: WriterAdmissionPolicy,
): StoryPlayAuthorityDeps {
  return {
    policy,
    funding: readSyntheticFunding(env) ?? databaseSponsoredFunding(),
  };
}

/** Builds per-transport funding from one process environment and the pinned routes. */
export function composeStoryPlayAuthorities(
  env: Record<string, string | undefined>,
  policies: Readonly<Partial<Record<ExecutionMode, WriterAdmissionPolicy>>>,
): StoryPlayAuthorityByTransport {
  const authority: Partial<Record<ExecutionMode, StoryPlayAuthorityDeps>> = {};
  for (const mode of ['live', 'scripted'] as const) {
    const policy = policies[mode];
    if (!policy) {
      continue;
    }
    if (policy.initialization.transport !== mode) {
      throw new Error(
        `policy transport ${policy.initialization.transport} does not match ${mode}`,
      );
    }
    authority[mode] = composeOneStoryPlayAuthority(env, policy);
  }
  return authority;
}

export function scriptedSelectionAllowed(
  runtime: StoryPlayRuntimeContext,
): boolean {
  return (
    runtime.deployment === 'development-poc' &&
    runtime.scriptedRuntimeConfigured
  );
}
