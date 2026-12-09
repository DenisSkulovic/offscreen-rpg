import type { OffscreenDeployment } from '../deployment.js';
import type { StoryPlayAuthorityDeps } from '../writing/usage.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import type { ExecutionMode } from '../schemas/selection.js';
import { databaseSponsoredFunding } from './database-sponsored-funding.js';
import { readLocalLiveAuthority } from './local-live-funding.js';
import { readSyntheticFunding } from './synthetic-funding.js';

/** Trusted writer authority keyed by Usage lane transport. */
export type StoryPlayAuthorityByTransport = Readonly<
  Partial<Record<ExecutionMode, StoryPlayAuthorityDeps>>
>;

export interface StoryPlayRuntimeContext {
  readonly authority: StoryPlayAuthorityByTransport;
  readonly deployment: OffscreenDeployment | undefined;
  /** A scripted invoker is configured for Worker Activities in development. */
  readonly scriptedRuntimeConfigured: boolean;
}

export function isDualStoryPlayRuntime(
  authority: StoryPlayAuthorityByTransport,
): boolean {
  return authority.live !== undefined && authority.scripted !== undefined;
}

export function singleConfiguredMode(
  authority: StoryPlayAuthorityByTransport,
): ExecutionMode | undefined {
  const modes = (['live', 'scripted'] as const).filter(
    (mode) => authority[mode] !== undefined,
  );
  return modes.length === 1 ? modes[0] : undefined;
}

/** The policy and funding for one persisted execution mode. */
export function authorityForMode(
  host: StoryPlayRuntimeContext | StoryPlayAuthorityByTransport,
  mode: ExecutionMode,
): StoryPlayAuthorityDeps | undefined {
  const authority = 'authority' in host ? host.authority : host;
  return authority[mode];
}

export function requireAuthorityForMode(
  host: StoryPlayRuntimeContext | StoryPlayAuthorityByTransport,
  mode: ExecutionMode,
): StoryPlayAuthorityDeps {
  const deps = authorityForMode(host, mode);
  if (!deps) {
    throw new Error(`story play authority is not configured for ${mode}`);
  }
  return deps;
}

/**
 * When only one transport is configured, accepts Story Play deps that carry `policy`
 * directly instead of an `authority` map.
 */
export function resolveCommandAuthority(
  deps: StoryPlayAuthorityDeps & {
    readonly authority?: StoryPlayAuthorityByTransport | undefined;
    readonly storyRuntime?: StoryPlayRuntimeContext | undefined;
  },
  mode: ExecutionMode,
): StoryPlayAuthorityDeps {
  const storyRuntime = deps.storyRuntime;
  if (storyRuntime) {
    return requireAuthorityForMode(storyRuntime, mode);
  }
  if (deps.authority) {
    return requireAuthorityForMode(deps.authority, mode);
  }
  if (deps.policy.initialization.transport !== mode) {
    throw new Error('story execution mode does not match configured transport');
  }
  return deps;
}

export function runtimeFromAuthority(
  authority: StoryPlayAuthorityByTransport,
  options: {
    readonly deployment?: OffscreenDeployment | undefined;
    readonly scriptedRuntimeConfigured?: boolean;
  } = {},
): StoryPlayRuntimeContext {
  return {
    authority,
    deployment: options.deployment,
    scriptedRuntimeConfigured: options.scriptedRuntimeConfigured ?? false,
  };
}

function composeOneStoryPlayAuthority(
  env: Record<string, string | undefined>,
  policy: WriterAdmissionPolicy,
): StoryPlayAuthorityDeps {
  if (
    env.STORY_SYNTHETIC_FUNDING !== undefined &&
    env.STORY_LIVE_AUTHORIZATION !== undefined
  ) {
    throw new Error(
      'Invalid story funding: STORY_SYNTHETIC_FUNDING, STORY_LIVE_AUTHORIZATION',
    );
  }
  const synthetic = readSyntheticFunding(env);
  if (synthetic !== undefined) {
    return { policy, funding: synthetic, liveAuthority: undefined };
  }
  const mission = readLocalLiveAuthority(env, policy);
  if (policy.initialization.transport === 'live') {
    return {
      policy,
      funding: databaseSponsoredFunding(),
      liveAuthority: mission?.authority,
    };
  }
  return {
    policy,
    funding: databaseSponsoredFunding(),
    liveAuthority: undefined,
  };
}

/** Builds per-transport funding from one process environment and the pinned routes. */
export function composeStoryPlayAuthorities(
  env: Record<string, string | undefined>,
  policies: Readonly<
    Partial<Record<ExecutionMode, WriterAdmissionPolicy>>
  >,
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
    runtime.scriptedRuntimeConfigured &&
    runtime.authority.scripted !== undefined
  );
}