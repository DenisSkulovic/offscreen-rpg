import type { ChangeHub } from './inspection/change-hub.js';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import { createImageGenerator } from '@offscreen/images';
import {
  openRouterRouting,
  quoteMicrousd,
  type StepInvoker,
} from '@offscreen/models/execution';
import { readCaptureForAdmission } from '@offscreen/stories';
import {
  composeOrientation,
  readProfileRevision,
} from '@offscreen/storyteller';
import type { AttemptContext } from './attempt/context.js';
import type { AttemptDeps } from './attempt/deps.js';
import type { ExecutionPolicy, Mode, StepPolicy } from './story-play.types.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import { readTexts } from './text.js';
import {
  storyChoice,
  storyPassage,
  storyStep,
} from './db/tables/progression.js';
import { atHandOf } from './at-hand.js';
import { chosenOptionText, stepContext } from './step-context.js';
import {
  usageRouteOf,
  type WriterRoute,
  type WriterRoutes,
} from './schemas/writer-routes.js';

/** The deadline of one step: the Worker's shutdown grace time exceeds it. */
export const STEP_DEADLINE_MS = 5 * 60_000;

/** SP-197: the MVP work limits of one attempt, the same for every mode and step kind. */
const STEP_LIMITS = {
  steps: 40,
  toolCalls: 80,
  tokens: 200_000,
  deadlineMs: STEP_DEADLINE_MS,
} as const;

const stepPolicy = (cap: string): StepPolicy => ({ cap, ...STEP_LIMITS });

/** Per mode and step kind: the route's cap and the package's work limits. */
function policyOf(routes: WriterRoutes): ExecutionPolicy {
  const of = (mode: Mode, kind: 'opening' | 'continuation'): StepPolicy => {
    const found = routes[mode];
    return stepPolicy(found?.capMicrousd[kind] ?? '0');
  };
  return {
    opening: {
      live: of('live', 'opening'),
      scripted: of('scripted', 'opening'),
    },
    continuation: {
      live: of('live', 'continuation'),
      scripted: of('scripted', 'continuation'),
    },
  };
}

/** The modes a deployment offers are the modes it has a route for. */
function modesOf(routes: WriterRoutes): Mode[] {
  return (['live', 'scripted'] as const).filter(
    (mode) => routes[mode] !== undefined,
  );
}

/** What both apps give Story Play: the database, where attempts start and notices go. */
export interface StoryPlayEnvironment {
  readonly db: Db;
  readonly deployment: 'development' | 'release';
  readonly routes: WriterRoutes;
  readonly startAttempt: (attemptId: string) => Promise<void>;
  readonly notify: (storyId: string) => void | Promise<void>;
  readonly changes?: ChangeHub;
  /** Where the Worker is told of each end an attempt reaches (SP-224). */
  readonly attemptEnded?: StoryPlayConfig['attemptEnded'];
  /** Where illustrations are offered: their storage and start. The generators are the composer's (SP-211). */
  readonly illustrations?: Omit<
    NonNullable<StoryPlayConfig['illustrations']>,
    'generators'
  >;
  /** The Worker's: whose records correct estimated costs (SP-221). */
  readonly suppliers?: StoryPlayConfig['suppliers'];
  readonly clock?: () => Date;
}

/** SP-211: development offers a scripted generator for the scripted mode; live illustrations are disabled. */
function illustrationGenerators(
  deployment: StoryPlayEnvironment['deployment'],
): NonNullable<StoryPlayConfig['illustrations']>['generators'] {
  return deployment === 'development'
    ? {
        scripted: createImageGenerator({
          kind: 'scripted',
          model: 'scripted/image',
          unitPriceMicrousd: 40_000,
          script: {
            submit: 'accept',
            delayMs: 3000,
            result: 'success',
            image: 'valid',
            costUsd: '0.03',
          },
        }),
      }
    : {};
}

/** The one place the apps' settings become Story Play's configuration. */
export function composeStoryPlayConfig(
  environment: StoryPlayEnvironment,
): StoryPlayConfig {
  const { routes } = environment;
  return {
    db: environment.db,
    deployment: environment.deployment,
    policy: policyOf(routes),
    routes,
    modes: modesOf(routes),
    startAttempt: environment.startAttempt,
    notify: environment.notify,
    ...(environment.changes && { changes: environment.changes }),
    ...(environment.attemptEnded && {
      attemptEnded: environment.attemptEnded,
    }),
    ...(environment.illustrations && {
      illustrations: {
        ...environment.illustrations,
        generators: illustrationGenerators(environment.deployment),
      },
    }),
    suppliers: environment.suppliers,
    clock: environment.clock ?? (() => new Date()),
  };
}

/** Microusd to reserve for one wire: the route's input ceiling and output bound at its unit prices (MOD-39). */
function quoteOf(found: WriterRoute): AttemptDeps['quote'] {
  return quoteMicrousd(found.unitPrices, {
    ...(found.maxInputTokensPerStep !== undefined && {
      maxInputTokens: found.maxInputTokensPerStep,
    }),
    maxOutputTokens: found.maxOutputTokensPerStep,
  });
}

/** SP-53: the Storyteller's words for one step, from the story's captured configuration. */
export function orientationOf(
  config: StoryPlayConfig,
): AttemptDeps['orientation'] {
  return async (context: AttemptContext) => {
    const { db } = config;
    const [step] = await db
      .select({ revision: storyStep.configurationRevision })
      .from(storyStep)
      .where(eq(storyStep.id, context.stepId));
    if (step === undefined) {
      throw new Error('the step to orient does not exist');
    }
    const capture = await db.transaction((tx) =>
      readCaptureForAdmission(tx, context.storyId, step.revision),
    );
    const profile = await readProfileRevision(db, {
      profileId: capture.profile.profileId,
      revisionId: capture.profile.revisionId,
    });
    const policy = config.policy[context.kind][context.mode];
    const continuation =
      context.kind === 'opening'
        ? null
        : await continuationOf(db, context.storyId);
    const atHand =
      continuation === null
        ? []
        : await atHandOf(db, context, continuation.number);
    return composeOrientation(
      {
        instructions: capture.storytellerPrompt ?? profile.body,
        hasSkills: profile.skillVersionIds.length > 0,
      },
      stepContext({
        capture,
        policy,
        continuation,
        atHand,
      }),
    );
  };
}

async function continuationOf(db: Db, storyId: string) {
  const [latest] = await db
    .select()
    .from(storyPassage)
    .where(eq(storyPassage.storyId, storyId))
    .orderBy(desc(storyPassage.number))
    .limit(1);
  if (latest === undefined) {
    throw new Error('a continuation has no passage to continue from');
  }
  const [choice] = await db
    .select({ option: storyChoice.option })
    .from(storyChoice)
    .where(
      and(
        eq(storyChoice.storyId, storyId),
        eq(storyChoice.passage, latest.number),
      ),
    );
  const options = z
    .array(z.object({ label: z.string(), risk: z.string().optional() }))
    .parse(latest.options);
  const text = (await readTexts(db, storyId, [latest.textId])).get(
    latest.textId,
  );
  const chosen = choice === undefined ? undefined : options[choice.option];
  if (text?.state !== 'present' || chosen === undefined) {
    throw new Error('the passage to continue from cannot be read');
  }
  return {
    number: latest.number,
    latestPassage: text.text,
    chosenOption: chosenOptionText(chosen),
  };
}

/** The route a reservation names: the derived Usage route and its execution host (SP-202). */
export function reservationRoute(found: WriterRoute): AttemptDeps['route'] {
  const { usageRoute, host } = usageRouteOf(found);
  return { ...usageRoute, host };
}

/** What the Worker gives one attempt: the mode's invoker, route and quote, and the Storyteller's words. */
export function composeAttemptDeps(input: {
  readonly config: StoryPlayConfig;
  readonly routes: WriterRoutes;
  readonly invokers: Partial<
    Record<Mode, Pick<StepInvoker, 'prepareWire' | 'invoke'>>
  >;
  readonly preview?: AttemptDeps['preview'];
}): (mode: Mode) => AttemptDeps {
  const orientation = orientationOf(input.config);
  return (mode) => {
    const found = input.routes[mode];
    const invoker = input.invokers[mode];
    if (found === undefined || invoker === undefined) {
      throw new Error(`this Worker has no ${mode} route`);
    }
    return {
      config: input.config,
      invoker,
      route: reservationRoute(found),
      quote: quoteOf(found),
      prices: found.unitPrices,
      orientation,
      ...(input.preview && { preview: input.preview }),
    };
  };
}

/** The provider routing a route's requests carry: only its provider; a live route caps its prices (MOD-40). */
export function providerRouting(
  found: WriterRoute,
  mode: Mode,
): Readonly<Record<string, unknown>> {
  return openRouterRouting(
    found.providerId,
    mode === 'live' ? found.unitPrices : undefined,
  );
}
