import type { ChangeHub } from './inspection/change-hub.js';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Db } from '@offscreen/db';
import type { StepInvoker } from '@offscreen/models/execution';
import { readCaptureForAdmission } from '@offscreen/stories';
import type { StepContext } from '@offscreen/storyteller';
import {
  composeOrientation,
  readProfileRevision,
} from '@offscreen/storyteller';
import type { AttemptContext } from './attempt/context.js';
import type { AttemptDeps, DiagnosticEvent } from './attempt/deps.js';
import type {
  ExecutionPolicy,
  Mode,
  StepPolicy,
  StoryPlayConfig,
} from './commands/shared.js';
import { readTexts } from './content/read.js';
import {
  storyChoice,
  storyPassage,
  storyStep,
} from './db/tables/progression.js';
import { readLibrary, readLibraryDocument } from './reads/library.js';
import { stepContext } from './step-context.js';
import type { WriterRoute, WriterRoutes } from './schemas/writer-routes.js';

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

/** What both apps give Story Play: the database, the release, where attempts start and notices go. */
export interface StoryPlayEnvironment {
  readonly db: Db;
  readonly release: StarterRelease;
  readonly deployment: 'development' | 'release';
  readonly routes: WriterRoutes;
  readonly startAttempt: (attemptId: string) => Promise<void>;
  readonly notify: (storyId: string) => void | Promise<void>;
  readonly changes?: ChangeHub;
  readonly clock?: () => Date;
}

/** The one place the apps' settings become Story Play's configuration. */
export function composeStoryPlayConfig(
  environment: StoryPlayEnvironment,
): StoryPlayConfig {
  const { routes } = environment;
  return {
    db: environment.db,
    release: environment.release,
    deployment: environment.deployment,
    policy: policyOf(routes),
    modes: modesOf(routes),
    startAttempt: environment.startAttempt,
    notify: environment.notify,
    ...(environment.changes && { changes: environment.changes }),
    clock: environment.clock ?? (() => new Date()),
  };
}

/** Microusd to reserve for one wire: the route's input ceiling and output bound at its unit prices. */
function quoteOf(found: WriterRoute): AttemptDeps['quote'] {
  const input = BigInt(found.unitPrices.inputMicrousdPerMillionTokens);
  const output = BigInt(found.unitPrices.outputMicrousdPerMillionTokens);
  const up = (tokens: bigint, price: bigint): bigint =>
    (tokens * price + 999_999n) / 1_000_000n;
  return (wire) => {
    const inputTokens =
      found.maxInputTokensPerStep === undefined
        ? BigInt(wire.bytes.byteLength)
        : BigInt(found.maxInputTokensPerStep);
    return (
      up(inputTokens, input) + up(BigInt(found.maxOutputTokensPerStep), output)
    );
  };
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
      profile,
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
    chosenOption:
      chosen.risk === undefined
        ? chosen.label
        : `${chosen.label} (risk: ${chosen.risk})`,
  };
}

/** One library entry at hand, read with its text. */
async function atHandEntry(
  db: Db,
  context: AttemptContext,
  passage: number,
  entry: { path: string; documentId: string; versionId: string },
): Promise<StepContext['atHand'][number]> {
  const document = await db.transaction((tx) =>
    readLibraryDocument(
      tx,
      { userId: context.actorId },
      {
        storyId: context.storyId,
        passage,
        documentId: entry.documentId,
        versionId: entry.versionId,
      },
    ),
  );
  if ('refused' in document) {
    throw new Error(`the document at hand ${entry.path} cannot be read`);
  }
  return {
    path: entry.path,
    title: entry.path,
    versionId: entry.versionId,
    text: document.text,
  };
}

async function atHandOf(db: Db, context: AttemptContext, passage: number) {
  const atHand: StepContext['atHand'][number][] = [];
  let cursor: string | undefined;
  do {
    const page = await db.transaction((tx) =>
      readLibrary(
        tx,
        { userId: context.actorId },
        {
          storyId: context.storyId,
          passage,
          ...(cursor === undefined ? {} : { cursor }),
        },
      ),
    );
    if ('refused' in page) {
      return atHand;
    }
    for (const entry of page.items) {
      if (entry.atHand) {
        atHand.push(await atHandEntry(db, context, passage, entry));
      }
    }
    cursor = page.next;
  } while (cursor !== undefined);
  return atHand;
}

/** What the Worker gives one attempt: the mode's invoker, route and quote, and the Storyteller's words. */
export function composeAttemptDeps(input: {
  readonly config: StoryPlayConfig;
  readonly routes: WriterRoutes;
  readonly invokers: Partial<
    Record<Mode, Pick<StepInvoker, 'prepareWire' | 'invoke'>>
  >;
  readonly diagnostics?: (event: DiagnosticEvent) => void | Promise<void>;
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
      route: { source: 'llm', provider: found.providerId, item: found.modelId },
      quote: quoteOf(found),
      orientation,
      ...(input.diagnostics && { diagnostics: input.diagnostics }),
      ...(input.preview && { preview: input.preview }),
    };
  };
}

/** The provider routing a route's requests carry: only its provider, no fallback, no retention. */
export function providerRouting(
  found: WriterRoute,
  mode: Mode,
): Readonly<Record<string, unknown>> {
  const perMillionUsd = (microusd: string): number => Number(microusd) / 1e6;
  return {
    only: [found.providerId],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    ...(mode === 'live' && {
      max_price: {
        prompt: perMillionUsd(found.unitPrices.inputMicrousdPerMillionTokens),
        completion: perMillionUsd(
          found.unitPrices.outputMicrousdPerMillionTokens,
        ),
        request: 0,
      },
    }),
  };
}
