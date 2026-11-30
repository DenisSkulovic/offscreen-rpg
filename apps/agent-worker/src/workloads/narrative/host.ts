/**
 * Fixed normal host generation for the story-execution fixture (CONSTRUCTION 5.1, 7.2).
 *
 * Normal-only: accepts exactly the verifyNormalBundle-issued object and the exact nine registered
 * Activity keys. No profile selector, queue, route, entry or Activity registry argument exists.
 * The proof-only generation lives solely in qualification test composition. No test hook, origin
 * switch or provider credential is accepted here. One Worker generation at a time: a second start
 * while one is live is refused, and stop awaits actual termination before the slot frees.
 */
import { readFileSync } from 'node:fs';
import type { TemporalHost } from '@offscreen/temporal-runtime';
import type { Activities } from '@offscreen/story-execution/server';
import { ACTIVITY_IDS } from './activity-contract.js';
import { assertVerifiedBundle, type VerifiedBundle } from './build-bundle.js';
import { PROFILE } from './profile.js';

/** Provider credential names that must be absent from the host process environment. */
const PROVIDER_CREDENTIAL =
  /(^|_)(OPENAI|ANTHROPIC|GOOGLE|GEMINI|MISTRAL|COHERE|GROQ|XAI|OPENROUTER|AZURE|BEDROCK|VERTEX|AI_GATEWAY)([_A-Z0-9]*)?(API_)?(KEY|TOKEN|SECRET)\b/i;

const REGISTERED_KEYS: readonly string[] = Object.freeze(
  Object.keys(ACTIVITY_IDS).sort(),
);

export type NormalGeneration = Readonly<{
  termination: Promise<void>;
  stop(): Promise<void>;
}>;

const live = new WeakSet<object>();

function refuse(reason: string): never {
  throw new Error(`story-execution-host: ${reason}`);
}

export async function startNormalGeneration(args: {
  host: TemporalHost;
  bundle: VerifiedBundle;
  activities: Activities;
  env?: Readonly<Record<string, string | undefined>>;
}): Promise<NormalGeneration> {
  const { host, bundle, activities } = args;
  if (typeof host !== 'object' || host === null) refuse('host required');
  const env = args.env ?? process.env;
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && value !== '' && PROVIDER_CREDENTIAL.test(name))
      refuse('provider credentials present');
  }
  assertVerifiedBundle(bundle, 'normal-fixture');
  if (
    bundle.queue !== PROFILE.taskQueue ||
    bundle.workflowTypes.length !== 1 ||
    bundle.workflowTypes[0] !== PROFILE.workflowType
  )
    refuse('bundle profile mismatch');
  const keys = Object.keys(activities ?? {}).sort();
  if (
    keys.length !== REGISTERED_KEYS.length ||
    keys.some((k, i) => k !== REGISTERED_KEYS[i])
  )
    refuse('activity registration keys mismatch');
  for (const k of keys) {
    if (
      typeof (activities as unknown as Record<string, unknown>)[k] !==
      'function'
    )
      refuse('activity registration not callable');
  }
  if (live.has(host)) refuse('a Worker generation is already live');
  const code = readFileSync(bundle.bundlePath, 'utf8');
  live.add(host);
  let started: { readonly termination: Promise<void> };
  try {
    started = await host.startWorker({
      taskQueue: PROFILE.taskQueue,
      workflowBundle: { code },
      activities: activities as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >,
      maxConcurrentActivityTaskExecutions:
        PROFILE.maxConcurrentActivityTaskExecutions,
      maxConcurrentWorkflowTaskExecutions:
        PROFILE.maxConcurrentWorkflowTaskExecutions,
      maxCachedWorkflows: PROFILE.maxCachedWorkflows,
    });
  } catch (error) {
    live.delete(host);
    throw error;
  }
  let stopping: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      try {
        await host.stopWorker();
        await started.termination;
      } finally {
        live.delete(host);
      }
    })();
    return stopping;
  };
  return Object.freeze({ termination: started.termination, stop });
}
