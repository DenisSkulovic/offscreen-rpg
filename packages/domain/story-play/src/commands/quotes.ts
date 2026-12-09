import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Actor } from '@offscreen/document-collections';
import {
  AuthorityDenied,
  INVENTION_DOMAINS,
  requireCurrentParticipant,
} from '@offscreen/stories';
import {
  defaultProfile,
  requireSelectableProfileInTransaction,
  resolveBuiltinRelease,
  type ProfilePin,
} from '@offscreen/storyteller';
import { digestOf } from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables/index.js';
import {
  signQuote,
  type QuoteKeyRing,
  type QuotePayload,
} from './quote-token.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import { verifyPreparedRelease } from '../publication/verify-prepared.js';
import {
  commandQuoteSchema,
  type CommandQuoteRequest,
} from '../schemas/commands.js';
import {
  type customSettings,
  effectiveSelectionSchema,
  executionModeSchema,
  launchSelectionSchema,
  preparedSettings,
  type EffectiveSelection,
  type ExecutionMode,
} from '../schemas/selection.js';
import {
  isDualStoryPlayRuntime,
  scriptedSelectionAllowed,
  singleConfiguredMode,
  type StoryPlayRuntimeContext,
} from '../execution/story-authority.js';
import { readStoryExecutionMode } from './story-execution-mode.js';
import { WRITER_PURPOSES, type WriterPurpose } from '../writing/policy.js';
import { currentTerms, FREE_LAUNCH_TERMS } from './consent.js';
import { canonicalIntentJson, sha256Hex, type JsonValue } from './intent.js';

/*
 * The quote composers. A quote reserves nothing and writes nothing: it pins the exact
 * selection and the caps that the admitting composer verifies again.
 */

export { effectiveSelectionSchema, launchSelectionSchema };
export type {
  EffectiveSelection,
  LaunchSelection,
} from '../schemas/selection.js';

const MAX_TTL_SECONDS = 600;

/** `STORY_QUOTE_TTL` in seconds: ten minutes is both the default and the maximum. */
export const quoteTtlSecondsSchema = z
  .int()
  .min(1)
  .max(MAX_TTL_SECONDS)
  .default(MAX_TTL_SECONDS);

/**
 * The selection as an intent envelope and its free-text bodies: the premise, and the
 * writer-facing overrides as one canonical JSON body. `prepareIntent` takes this shape.
 */
export function selectionContent(selection: EffectiveSelection): {
  readonly envelope: { readonly [key: string]: JsonValue };
  readonly texts: Readonly<Record<string, string>>;
} {
  if (selection.kind === 'custom') {
    const { premise: text, creativeSettings, executionMode, ...rest } =
      selection;
    const { overrides, ...choices } = creativeSettings;
    return {
      envelope: {
        ...rest,
        ...(executionMode === undefined ? {} : { executionMode }),
        creativeSettings: choices,
      } as {
        [key: string]: JsonValue;
      },
      texts: {
        premise: text,
        overrides: canonicalIntentJson(overrides as JsonValue),
      },
    };
  }
  const { supportedCustomization, executionMode, ...rest } = selection;
  const { creativeSettings, ...customization } = supportedCustomization;
  const { overrides, ...choices } = creativeSettings;
  return {
    envelope: {
      ...rest,
      ...(executionMode === undefined ? {} : { executionMode }),
      supportedCustomization: {
        ...customization,
        creativeSettings: choices,
      },
    },
    texts: { overrides: canonicalIntentJson(overrides as JsonValue) },
  };
}

/** Free text enters the digest only as content digests. */
export function selectionDigest(selection: EffectiveSelection): string {
  const { envelope, texts } = selectionContent(selection);
  return sha256Hex(
    canonicalIntentJson({
      ...envelope,
      texts: Object.fromEntries(
        Object.entries(texts).map(([name, text]) => [name, digestOf(text)]),
      ),
    }),
  );
}

export interface QuoteDeps {
  readonly policy: WriterAdmissionPolicy;
  readonly keys: QuoteKeyRing;
  /** Parsed with `quoteTtlSecondsSchema`; a value above the maximum throws. */
  readonly ttlSeconds?: number | undefined;
  readonly storyRuntime?: StoryPlayRuntimeContext | undefined;
}

export interface LaunchQuoteDeps extends QuoteDeps {
  /** The server's `readStarterRelease` result. */
  readonly release: StarterRelease;
}

export interface Quote {
  readonly status: 'quoted';
  readonly quoteToken: string;
  /** Decimal micro-USD strings. */
  readonly phaseCaps: QuotePayload['phaseCaps'];
  readonly total: string;
  readonly expiresAt: string;
}

export type LaunchQuoteRefusal =
  | 'invalid_selection'
  | 'premise_too_long'
  | 'too_many_references'
  | 'selection_stale'
  | 'default_profile_unavailable'
  | 'execution_mode_unavailable';

export type LaunchQuoteResult =
  | (Quote & {
      readonly launchId: string;
      readonly effectiveSelection: EffectiveSelection;
    })
  | { readonly status: 'refused'; readonly code: LaunchQuoteRefusal };

type Resolution =
  | { readonly ok: true; readonly selection: EffectiveSelection }
  | { readonly ok: false; readonly code: LaunchQuoteRefusal };

const stale = { ok: false, code: 'selection_stale' } as const;

/** Whether the actor may newly select this exact revision. Takes a share lock only. */
async function selectable(
  db: Db,
  actor: Actor,
  pin: ProfilePin,
): Promise<boolean> {
  const result = await db.transaction((tx) =>
    requireSelectableProfileInTransaction(tx, actor.userId, pin),
  );
  return result.status === 'selectable';
}

/** The open-world default of an original custom world (OD-W6-8a). */
function openWorld(): z.infer<typeof customSettings> {
  const broad = () =>
    Object.fromEntries(
      INVENTION_DOMAINS.map((domain) => [domain, 'broad']),
    ) as z.infer<typeof customSettings>['invention'];
  return {
    overrides: {},
    invention: broad(),
    inventionPreset: 'open-world',
    inventionCeiling: broad(),
  };
}

function resolveExecutionMode(
  selection: z.infer<typeof launchSelectionSchema>,
  runtime: StoryPlayRuntimeContext | undefined,
  fallback: ExecutionMode,
): ExecutionMode | 'execution_mode_unavailable' {
  const requested = selection.executionMode;
  const authority = runtime?.authority ?? {};
  const dual = runtime ? isDualStoryPlayRuntime(authority) : false;
  const only = runtime ? singleConfiguredMode(authority) : undefined;
  if (requested === 'scripted') {
    if (!runtime || !scriptedSelectionAllowed(runtime)) {
      return 'execution_mode_unavailable';
    }
    return 'scripted';
  }
  if (requested === 'live') {
    if (authority.live === undefined) {
      return 'execution_mode_unavailable';
    }
    return 'live';
  }
  if (dual) {
    return authority.live !== undefined ? 'live' : 'execution_mode_unavailable';
  }
  if (only) {
    return only;
  }
  return executionModeSchema.parse(fallback);
}

async function resolveSelection(
  db: Db,
  release: StarterRelease,
  actor: Actor,
  selection: z.infer<typeof launchSelectionSchema>,
  runtime: StoryPlayRuntimeContext | undefined,
  fallback: ExecutionMode,
): Promise<Resolution> {
  const chosenMode = resolveExecutionMode(selection, runtime, fallback);
  if (chosenMode === 'execution_mode_unavailable') {
    return { ok: false, code: chosenMode };
  }
  const executionMode = chosenMode;
  if (selection.kind === 'custom') {
    const { templatePin } = selection;
    if (templatePin && release.resolveTemplate(templatePin).status !== 'ok') {
      return stale;
    }
    let { profilePin } = selection;
    if (profilePin) {
      if (!(await selectable(db, actor, profilePin))) {
        return stale;
      }
    } else {
      const found = await defaultProfile(db);
      if (found.status !== 'available') {
        return { ok: false, code: 'default_profile_unavailable' };
      }
      profilePin = found.pin;
    }
    return {
      ok: true,
      selection: {
        ...selection,
        profilePin,
        creativeSettings: selection.creativeSettings ?? openWorld(),
        executionMode,
      },
    };
  }

  const { experiencePin, supportedCustomization = {} } = selection;
  // Verification proves the held bytes; the summary below supplies the release metadata.
  if (verifyPreparedRelease(release, experiencePin).status !== 'verified') {
    return stale;
  }
  const found = release.resolveExperience(experiencePin);
  if (found.status !== 'ok') {
    return stale;
  }
  const experience = found.value;
  const profilePin =
    supportedCustomization.profilePin ??
    (await resolveBuiltinRelease(db, experience.recommendedProfile));
  if (!profilePin || !(await selectable(db, actor, profilePin))) {
    return stale;
  }
  return {
    ok: true,
    selection: {
      ...selection,
      supportedCustomization: {
        profilePin,
        references: supportedCustomization.references ?? [],
        creativeSettings:
          supportedCustomization.creativeSettings ??
          preparedSettings.parse({
            overrides: {},
            invention: experience.recommendedInvention,
            inventionPreset: experience.inventionPreset,
          }),
      },
      executionMode,
    },
  };
}

function refusalOf(error: z.ZodError): LaunchQuoteRefusal {
  for (const issue of error.issues) {
    if (issue.message === 'premise_too_long') {
      return 'premise_too_long';
    }
    if (issue.message === 'too_many_references') {
      return 'too_many_references';
    }
  }
  return 'invalid_selection';
}

/** `now + ttl` on the primary, read in one statement. */
async function expiryFrom(db: Db | Tx, ttlSeconds: number): Promise<string> {
  const { rows } = await db.execute<{ expiresAtMs: string }>(
    sql`select floor(extract(epoch from clock_timestamp() + make_interval(secs => ${ttlSeconds}::double precision)) * 1000)::bigint::text as "expiresAtMs"`,
  );
  const [row] = rows;
  if (!row) {
    throw new Error('the database clock returned no row');
  }
  return new Date(Number(row.expiresAtMs)).toISOString();
}

const totalOf = (caps: QuotePayload['phaseCaps']): string =>
  Object.values(caps)
    .reduce((sum, cap) => sum + BigInt(cap ?? 0), 0n)
    .toString();

function signed(keys: QuoteKeyRing, payload: Omit<QuotePayload, 'v'>): Quote {
  return {
    status: 'quoted',
    quoteToken: signQuote(keys, { v: 1, ...payload }),
    phaseCaps: payload.phaseCaps,
    total: totalOf(payload.phaseCaps),
    expiresAt: payload.expiresAt,
  };
}

/** Each call mints a new `launchId`, so one launch id has exactly one quote. */
export async function quoteLaunch(
  db: Db,
  deps: LaunchQuoteDeps,
  actor: Actor,
  selection: unknown,
): Promise<LaunchQuoteResult> {
  const ttl = quoteTtlSecondsSchema.parse(deps.ttlSeconds);
  const parsed = launchSelectionSchema.safeParse(selection);
  if (!parsed.success) {
    return { status: 'refused', code: refusalOf(parsed.error) };
  }
  const resolved = await resolveSelection(
    db,
    deps.release,
    actor,
    parsed.data,
    deps.storyRuntime,
    deps.policy.initialization.transport,
  );
  if (!resolved.ok) {
    return { status: 'refused', code: resolved.code };
  }
  const effectiveSelection = resolved.selection;
  const launchPolicy =
    deps.storyRuntime && effectiveSelection.executionMode
      ? deps.storyRuntime.authority[effectiveSelection.executionMode]?.policy ??
        deps.policy
      : deps.policy;
  const terms =
    effectiveSelection.kind === 'prepared'
      ? FREE_LAUNCH_TERMS
      : currentTerms(launchPolicy, ['initialization', 'opening']);
  const launchId = randomUUID();
  return {
    ...signed(deps.keys, {
      actorId: actor.userId,
      commandKey: launchId,
      purpose: 'launch',
      selectionDigest: selectionDigest(effectiveSelection),
      ...terms,
      expiresAt: await expiryFrom(db, ttl),
    }),
    launchId,
    effectiveSelection,
  };
}

export type { CommandQuoteRequest };

type CommandTuple = CommandQuoteRequest extends infer Request
  ? Request extends CommandQuoteRequest
    ? Pick<Request, 'purpose' | 'tuple'>
    : never
  : never;

/** The selection digest of a command on an existing story. */
export function commandSelectionDigest(
  storyId: string,
  { purpose, tuple }: CommandTuple,
): string {
  return sha256Hex(canonicalIntentJson({ purpose, storyId, tuple }));
}

export type CommandQuoteResult =
  | (Quote & { readonly commandKey: string })
  | {
      readonly status: 'refused';
      readonly code: 'invalid_input' | 'not_available' | 'retry_not_eligible';
    };

/** The one phase of the admission that a retry would run again. */
async function retryPhase(
  tx: Tx,
  storyId: string,
  attemptId: string,
): Promise<WriterPurpose | undefined> {
  const [row] = await tx
    .select({ purpose: storyPlayAdmission.purpose })
    .from(storyPlayAttempt)
    .innerJoin(
      storyPlayAdmission,
      eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
    )
    .where(
      and(
        eq(storyPlayAttempt.id, attemptId),
        eq(storyPlayAdmission.storyId, storyId),
      ),
    );
  return WRITER_PURPOSES.find((purpose) => purpose === row?.purpose);
}

/**
 * Quotes a decision, opening start or retry. It checks current play authority and nothing
 * about eligibility; the command composer does that under its locks.
 */
export async function quoteCommand(
  db: Db,
  deps: QuoteDeps,
  actor: Actor,
  storyId: string,
  request: unknown,
): Promise<CommandQuoteResult> {
  const ttl = quoteTtlSecondsSchema.parse(deps.ttlSeconds);
  const parsed = commandQuoteSchema.safeParse(request);
  if (!parsed.success || !z.uuid().safeParse(storyId).success) {
    return { status: 'refused', code: 'invalid_input' };
  }
  const command = parsed.data;

  // Not a read-only transaction: the member row is read `FOR SHARE`.
  return db.transaction(async (tx): Promise<CommandQuoteResult> => {
    try {
      await requireCurrentParticipant(tx, {
        storyId,
        userId: actor.userId,
        capability: 'play',
      });
    } catch (error) {
      if (error instanceof AuthorityDenied) {
        return { status: 'refused', code: 'not_available' };
      }
      throw error;
    }
    const phase =
      command.purpose === 'decision'
        ? 'continuation'
        : command.purpose === 'opening-start'
          ? 'opening'
          : await retryPhase(tx, storyId, command.tuple.expectedAttemptId);
    if (!phase) {
      return { status: 'refused', code: 'retry_not_eligible' };
    }
    let commandPolicy = deps.policy;
    if (
      deps.storyRuntime &&
      isDualStoryPlayRuntime(deps.storyRuntime.authority)
    ) {
      const storyMode = await readStoryExecutionMode(tx, storyId);
      if (!storyMode.ok) {
        return { status: 'refused', code: 'not_available' };
      }
      commandPolicy =
        deps.storyRuntime.authority[storyMode.mode]?.policy ?? deps.policy;
      if (commandPolicy.initialization.transport !== storyMode.mode) {
        return { status: 'refused', code: 'not_available' };
      }
    }
    return {
      ...signed(deps.keys, {
        actorId: actor.userId,
        commandKey: command.commandKey,
        purpose: command.purpose,
        selectionDigest: commandSelectionDigest(storyId, command),
        ...currentTerms(commandPolicy, [phase]),
        expiresAt: await expiryFrom(tx, ttl),
      }),
      commandKey: command.commandKey,
    };
  });
}
