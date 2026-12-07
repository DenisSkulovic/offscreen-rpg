import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Actor } from '@offscreen/document-collections';
import {
  lockStoryRoot,
  readCaptureForAdmission,
  StoryCreationRefused,
  type ConfigurationCapture,
  type CreationOrigin,
} from '@offscreen/stories';
import {
  checkCombinedAffordability,
  discoverMonetaryPolicy,
  financeTransaction,
  lockActorAndPayer,
  openOperation,
  type FinanceLock,
  type RuleProposal,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { compositionDigest } from '../execution/composition-digest.js';
import {
  quotePayloadSchema,
  verifyQuote,
  type QuoteKeyRing,
  type QuotePayload,
} from '../execution/quote-token.js';
import {
  buildAdmission,
  findUsageLane,
  storyPlayTrustedContext,
  type StoryPlayAuthorityDeps,
} from '../execution/usage-binding.js';
import type { WriterAdmissionPolicy } from '../execution/writer-policy.js';
import { verifyPreparedRelease } from '../prepared/verify.js';
import { publishPreparedOpening } from '../publication/prepared-opening.js';
import { PublicationRefusal } from '../publication/prepare.js';
import { launchRequestSchema } from '../schemas/commands.js';
import type { WriterPurpose } from '../writer/policy.js';
import {
  createLaunchStory,
  currentPlayer,
  insertFundedAttempt,
  persistAdmission,
  replayCommand,
  requireReadCommitted,
} from './admit.js';
import {
  admissionShape,
  insertCommand,
  lockCommandKey,
  lockContentScopeShared,
  type AdmissionShape,
  type AdmitResult,
} from './command.js';
import {
  canonicalIntentJson,
  prepareIntent,
  sha256Hex,
  storeIntentContent,
  type JsonValue,
  type PreparedIntent,
} from './intent.js';
import {
  effectiveSelectionSchema,
  selectionContent,
  selectionDigest,
  type EffectiveSelection,
} from './quote.js';

/*
 * The launch transaction T0 (shared contracts section 2.2). A generated launch runs in
 * Usage's finance transaction; a prepared launch has no provider expense and never calls
 * Usage. Lock order: finance lock, actor and payer, command key, story root of an existing
 * story, shared content scope lock, grant and policy, Story Play rows.
 */

/** The title of a story that was given none (FSX section 2). */
const UNTITLED = 'Untitled story';
const ATTEMPT_DEADLINE_HOURS = 24;

export const launchInputSchema = z
  .strictObject({
    launchId: z.uuid(),
    /** The quote's `effectiveSelection`, submitted back. */
    selection: effectiveSelectionSchema,
    quoteToken: launchRequestSchema.shape.quoteToken,
    openingPolicy: launchRequestSchema.shape.openingPolicy,
  })
  .refine(
    ({ selection, openingPolicy }) =>
      selection.kind !== 'prepared' || openingPolicy === 'continue',
    { message: 'a prepared launch has no opening to hold' },
  );
export type LaunchInput = z.input<typeof launchInputSchema>;
type ParsedLaunch = z.output<typeof launchInputSchema>;

export interface LaunchDeps extends StoryPlayAuthorityDeps {
  readonly keys: QuoteKeyRing;
  /** The server's `readStarterRelease` result. */
  readonly release: StarterRelease;
  /** Absent: `hold` is refused. */
  readonly holdPermitted?: (tx: Tx, actor: Actor) => Promise<boolean>;
  /** Absent: an inspection request is refused. */
  readonly designate?: (
    tx: Tx,
    actor: Actor,
    storyId: string,
  ) => Promise<'designated' | 'inspection_not_permitted'>;
  /** Best effort, after a committed admission only. */
  readonly hints?:
    { storyChanged(storyId: string): void | Promise<void> } | undefined;
  /** Replaced only by tests. */
  readonly financeTransaction?: typeof financeTransaction;
}

export interface Refused {
  readonly status: 'refused';
  /** A launch code, or the funding refusal's own reason. */
  readonly code: string;
}
export interface Unknown {
  /** The transaction body completed and COMMIT was not acknowledged: read the status. */
  readonly status: 'commitUnknown';
}

export type LaunchResult =
  | {
      readonly status: 'admitted' | 'replayed';
      readonly launchId: string;
      readonly storyId: string;
      /** The initialization attempt to start; null for a prepared launch. */
      readonly attemptId: string | null;
    }
  | Refused
  | Unknown;

/** Thrown inside a transaction body so that every write rolls back. Has no `code` member:
 * `financeTransaction` would take that for a database failure. */
export class AdmissionRefused extends Error {
  constructor(readonly refusal: string) {
    super(`admission refused: ${refusal}`);
    this.name = 'AdmissionRefused';
  }
}

const refused = (code: string): Refused => ({ status: 'refused', code });
const refuse = (code: string): never => {
  throw new AdmissionRefused(code);
};

/** The thrown refusals of an admission body; anything else is a defect and propagates. */
function thrownRefusal(error: unknown): Refused {
  if (error instanceof AdmissionRefused) return refused(error.refusal);
  if (error instanceof StoryCreationRefused)
    return refused(error.outcome.kind.replace('-', '_'));
  if (error instanceof PublicationRefusal && error.code === 'selection-stale')
    return refused('selection_stale');
  throw error;
}

/** One finance transaction with the composers' result mapping. */
export async function runFundedAdmission<T>(
  db: Db,
  run: typeof financeTransaction,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T | Refused | Unknown> {
  let result;
  try {
    result = await run(db, body);
  } catch (error) {
    return thrownRefusal(error);
  }
  switch (result.status) {
    case 'committed':
      return result.value;
    case 'commitUnknown':
      return { status: 'commitUnknown' };
    case 'denied':
      return refused(result.reason);
    case 'conflict':
      return refused('operation_conflict');
  }
}

/** One READ COMMITTED transaction without the finance lock, with the same mapping. */
async function runUnfundedAdmission<T>(
  db: Db,
  body: (tx: Tx) => Promise<T>,
): Promise<T | Refused | Unknown> {
  let completed = false;
  try {
    return await db.transaction(
      async (tx) => {
        const value = await body(tx);
        completed = true;
        return value;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (completed) return { status: 'commitUnknown' };
    return thrownRefusal(error);
  }
}

const consentSchema = z.strictObject({
  phaseCaps: quotePayloadSchema.shape.phaseCaps,
  priceDigest: quotePayloadSchema.shape.priceDigest,
  route: quotePayloadSchema.shape.route,
});
/** What the player agreed to by sending a quote. */
export type QuotedConsent = Pick<
  QuotePayload,
  'phaseCaps' | 'priceDigest' | 'route'
>;

/**
 * The quote's part of a command intent: the digest of the exact token and the terms it
 * states. Not a verification, so that a replay compares after expiry or key rotation;
 * `requireLiveQuote` verifies before anything is admitted.
 */
export function quotedTerms(
  token: string,
): { quoteTokenDigest: string; consent: QuotedConsent } | undefined {
  let value: unknown;
  try {
    value = JSON.parse(
      Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('latin1'),
    );
  } catch {
    return undefined;
  }
  const parsed = quotePayloadSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { phaseCaps, priceDigest, route } = parsed.data;
  return {
    quoteTokenDigest: sha256Hex(token),
    consent: { phaseCaps, priceDigest, route },
  };
}

/** The consent stored in a command receipt intent. */
export function readConsent(intent: string): QuotedConsent {
  const { consent } = JSON.parse(intent) as { consent?: unknown };
  return consentSchema.parse(consent);
}

/** The terms a quote of these phases states now. */
export function currentTerms(
  policy: WriterAdmissionPolicy,
  phases: readonly WriterPurpose[],
): QuotedConsent {
  const { priceDigest, routeId, routeVersion } = policy.opening;
  return {
    phaseCaps: Object.fromEntries(
      phases.map((phase) => [phase, policy[phase].capMicrousd]),
    ),
    priceDigest,
    route: { routeId, routeVersion },
  };
}

/** A prepared launch has no provider expense. */
const FREE_LAUNCH: QuotedConsent = {
  phaseCaps: { initialization: '0', opening: '0' },
  priceDigest: null,
  route: null,
};

/**
 * Step 4, called under the command-key lock: the token is this actor's, command's and
 * selection's, states the current terms, and has not expired on the primary clock.
 */
export async function requireLiveQuote(
  tx: Tx,
  keys: QuoteKeyRing,
  token: string,
  expected: Pick<
    QuotePayload,
    'actorId' | 'commandKey' | 'purpose' | 'selectionDigest'
  > & { readonly terms: QuotedConsent },
): Promise<void> {
  const verified = verifyQuote(keys, token, expected);
  if (!verified.ok) return refuse('quote_invalid');
  const {
    selectionDigest: digest,
    phaseCaps,
    priceDigest,
    route,
  } = verified.payload;
  if (
    digest !== expected.selectionDigest ||
    canonicalIntentJson({ phaseCaps, priceDigest, route } as JsonValue) !==
      canonicalIntentJson(expected.terms as JsonValue)
  )
    return refuse('quote_invalid');
  const { rows } = await tx.execute<{ live: boolean }>(
    sql`select clock_timestamp() < ${verified.payload.expiresAt}::timestamptz as "live"`,
  );
  if (rows[0]?.live !== true) refuse('quote_expired');
}

/** The transaction's `now()` plus the deadline, so it equals `started_at` plus 24 hours. */
async function attemptDeadline(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ deadlineMs: string }>(
    sql`select floor(extract(epoch from now() + make_interval(hours => ${ATTEMPT_DEADLINE_HOURS}::int)) * 1000)::bigint::text as "deadlineMs"`,
  );
  const [row] = rows;
  if (!row) throw new Error('the database clock returned no row');
  return new Date(Number(row.deadlineMs)).toISOString();
}

/** Only exhausted headroom is the player's allowance; the rest is funding configuration. */
export const fundingRefusalCode = (reason: string): string =>
  reason === 'rule_headroom' ? 'insufficient_allowance' : reason;

/**
 * Step 6: affordability of `affordable` (one or two phases), then the whole-task envelope of
 * this attempt. No physical reservation. Refusals throw `AdmissionRefused`.
 */
export async function openAttemptOperation(
  tx: Tx,
  fin: FinanceLock,
  deps: StoryPlayAuthorityDeps,
  input: {
    readonly purpose: WriterPurpose;
    readonly affordable: readonly WriterPurpose[];
    readonly attemptId: string;
    readonly actorId: string;
    /** From `lockActorAndPayer`. */
    readonly accountId: string;
    readonly storyId: string;
  },
): Promise<string> {
  const { accountId, storyId } = input;
  const lane = await findUsageLane(tx, deps.policy[input.purpose]);
  if (lane.status === 'denied') return refuse(lane.reason);
  const money = await discoverMonetaryPolicy(tx, fin, { accountId, storyId });
  if (money.status === 'denied')
    return refuse(fundingRefusalCode(money.reason));
  const { scopeRevisions } = money;
  const proposals: RuleProposal[] = input.affordable.map((purpose) => {
    const { routeId, providerId, modelId, capMicrousd } = deps.policy[purpose];
    return {
      capability: 'play',
      routeId,
      providerId,
      modelId,
      purpose,
      capMicrousd: BigInt(capMicrousd),
    };
  });
  const affordability = await checkCombinedAffordability(
    tx,
    fin,
    { accountId, storyId, scopeRevisions },
    proposals,
  );
  if (affordability.status === 'denied')
    return refuse(fundingRefusalCode(affordability.reason));
  const opened = await openOperation(
    tx,
    fin,
    storyPlayTrustedContext(deps, fin),
    buildAdmission({
      purpose: input.purpose,
      attemptId: input.attemptId,
      accountId,
      laneId: lane.laneId,
      actorId: input.actorId,
      storyId,
      scopeRevisions,
      expiresAt: await attemptDeadline(tx),
      policy: deps.policy,
    }),
  );
  if (opened.status === 'denied')
    return refuse(fundingRefusalCode(opened.reason));
  // The attempt id is new, so no operation can already exist for it.
  if (opened.status !== 'opened')
    throw new Error(`unexpected operation outcome: ${opened.status}`);
  return opened.operationId;
}

/** The manifest integrity digest of a generated admission over its captured configuration. */
export function admissionCompositionDigest(
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
  capture: Pick<ConfigurationCapture, 'profile'>,
): string {
  const selected = policy[purpose];
  return compositionDigest({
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
  });
}

interface Launch {
  readonly actor: Actor;
  readonly input: ParsedLaunch;
  readonly intent: PreparedIntent;
}

type Admitted = Extract<LaunchResult, { status: 'admitted' | 'replayed' }>;

/** A replay or a non-continuing Story creation outcome as the launch's result. */
function settled(launchId: string, result: AdmitResult): Admitted {
  switch (result.kind) {
    case 'replayed':
      return {
        status: 'replayed',
        launchId,
        storyId: result.storyId,
        attemptId: result.attemptId,
      };
    case 'not-available':
      return refuse('not_available');
    case 'operation-conflict':
      return refuse('operation_conflict');
    case 'invalid-input':
      return refuse('invalid_selection');
    default:
      throw new Error(`unexpected launch outcome: ${result.kind}`);
  }
}

/** Steps 2b and 3: the command key, then the receipt, before anything current is consulted. */
async function lockAndReplay(
  tx: Tx,
  { actor, input, intent }: Launch,
): Promise<Admitted | undefined> {
  await lockCommandKey(tx, actor.userId, input.launchId);
  const replay = await replayCommand(tx, actor.userId, input.launchId, intent);
  return replay && settled(input.launchId, replay);
}

const quoteOf = (
  { actor, input }: Launch,
  terms: QuotedConsent,
): Parameters<typeof requireLiveQuote>[3] => ({
  actorId: actor.userId,
  commandKey: input.launchId,
  purpose: 'launch',
  selectionDigest: selectionDigest(input.selection),
  terms,
});

/** Step 5, then the inspection request. */
async function createSelected(
  tx: Tx,
  deps: LaunchDeps,
  { actor, input, intent }: Launch,
  story: Readonly<Record<string, unknown>>,
  origin: CreationOrigin | undefined,
): Promise<{ storyId: string } | { replay: Admitted }> {
  const created = await createLaunchStory(tx, {
    userId: actor.userId,
    commandKey: input.launchId,
    story,
    prepared: intent,
    origin,
  });
  if (created.kind !== 'new')
    return { replay: settled(input.launchId, created) };
  const { storyId } = created;
  if (input.selection.inspect) {
    const designation =
      (await deps.designate?.(tx, actor, storyId)) ??
      'inspection_not_permitted';
    if (designation !== 'designated') refuse(designation);
  }
  return { storyId };
}

/** Step 5b, then the member and configuration the admission captures. */
async function captureNewStory(
  tx: Tx,
  { actor, intent }: Launch,
  storyId: string,
): Promise<{ memberId: string; capture: ConfigurationCapture }> {
  await lockContentScopeShared(tx, storyId);
  await storeIntentContent(tx, storyId, intent.contents);
  const participant = await currentPlayer(tx, storyId, actor.userId);
  if (!participant) return refuse('not_available');
  return {
    memberId: participant.memberId,
    capture: await readCaptureForAdmission(tx, storyId),
  };
}

function launchShape(
  purpose: 'initialization' | 'prepared-opening',
  openingPolicy: string | null,
): AdmissionShape {
  const result = admissionShape({ purpose, baseSequence: 0, openingPolicy });
  if (!result.ok) throw new Error(result.issues.join('; '));
  return result.shape;
}

async function generatedLaunch(
  tx: Tx,
  fin: FinanceLock,
  deps: LaunchDeps,
  launch: Launch,
  selection: Extract<EffectiveSelection, { kind: 'custom' }>,
  attemptId: string,
): Promise<Admitted> {
  const { actor, input, intent } = launch;
  await requireReadCommitted(tx);
  // A refused payer is acted on only after the replay: a committed launch stays readable.
  const payer = await lockActorAndPayer(tx, fin, actor.userId);
  const replay = await lockAndReplay(tx, launch);
  if (replay) return replay;
  await requireLiveQuote(
    tx,
    deps.keys,
    input.quoteToken,
    quoteOf(launch, currentTerms(deps.policy, ['initialization', 'opening'])),
  );
  if (payer.status === 'denied') return refuse(payer.reason);
  if (
    input.openingPolicy === 'hold' &&
    !(await deps.holdPermitted?.(tx, actor))
  )
    return refuse('hold_not_permitted');
  const { templatePin } = selection;
  if (templatePin && deps.release.resolveTemplate(templatePin).status !== 'ok')
    return refuse('selection_stale');

  const created = await createSelected(
    tx,
    deps,
    launch,
    {
      title: UNTITLED,
      profilePin: selection.profilePin,
      direction: selection.premise,
      references: selection.references,
      creativeSettings: selection.creativeSettings,
    },
    templatePin && { kind: 'template', pin: templatePin },
  );
  if ('replay' in created) return created.replay;
  const { storyId } = created;
  const { memberId, capture } = await captureNewStory(tx, launch, storyId);
  const usageOperationId = await openAttemptOperation(tx, fin, deps, {
    purpose: 'initialization',
    affordable: ['initialization', 'opening'],
    attemptId,
    actorId: actor.userId,
    accountId: payer.accountId,
    storyId,
  });

  const admissionId = await persistAdmission(tx, {
    storyId,
    shape: launchShape('initialization', input.openingPolicy),
    memberId,
    configurationRevision: capture.configurationRevision,
    intent: intent.intent,
    compositionDigest: admissionCompositionDigest(
      deps.policy,
      'initialization',
      capture,
    ),
  });
  await insertFundedAttempt(tx, {
    attemptId,
    admissionId,
    ordinal: 1,
    usageOperationId,
  });
  await insertCommand(tx, {
    actorUserId: actor.userId,
    commandKey: input.launchId,
    kind: 'launch',
    intent: intent.intent,
    intentDigest: intent.intentDigest,
    storyId,
    admissionId,
    attemptId,
  });
  return { status: 'admitted', launchId: input.launchId, storyId, attemptId };
}

async function preparedLaunch(
  tx: Tx,
  deps: LaunchDeps,
  launch: Launch,
  selection: Extract<EffectiveSelection, { kind: 'prepared' }>,
): Promise<Admitted> {
  const { actor, input, intent } = launch;
  await requireReadCommitted(tx);
  const replay = await lockAndReplay(tx, launch);
  if (replay) return replay;
  await requireLiveQuote(
    tx,
    deps.keys,
    input.quoteToken,
    quoteOf(launch, FREE_LAUNCH),
  );
  const pin = selection.experiencePin;
  const verified = verifyPreparedRelease(deps.release, pin);
  const found = deps.release.resolveExperience(pin);
  if (verified.status !== 'verified' || found.status !== 'ok')
    return refuse('selection_stale');
  const experience = found.value;
  const { profilePin, references, creativeSettings } =
    selection.supportedCustomization;

  const created = await createSelected(
    tx,
    deps,
    launch,
    {
      title: experience.title,
      profilePin,
      direction: verified.start,
      references,
      creativeSettings,
    },
    {
      kind: 'prepared',
      pin,
      inventionCeiling: experience.inventionMaximum,
      releaseInvention: experience.recommendedInvention,
      locks: [...experience.locks].sort(),
    },
  );
  if ('replay' in created) return created.replay;
  const { storyId } = created;
  // Root before the content scope lock, as every root holder does.
  const root = await lockStoryRoot(tx, storyId);
  if (!root) throw new Error('the created story has no root');
  const { memberId, capture } = await captureNewStory(tx, launch, storyId);
  const admissionId = await persistAdmission(tx, {
    storyId,
    shape: launchShape('prepared-opening', null),
    memberId,
    configurationRevision: capture.configurationRevision,
    intent: intent.intent,
  });
  await publishPreparedOpening(tx, {
    storyId,
    userId: actor.userId,
    admissionId,
    collectionId: root.managedCollectionId,
    pin,
    release: deps.release,
  });
  await insertCommand(tx, {
    actorUserId: actor.userId,
    commandKey: input.launchId,
    kind: 'launch',
    intent: intent.intent,
    intentDigest: intent.intentDigest,
    storyId,
    admissionId,
    attemptId: null,
  });
  return {
    status: 'admitted',
    launchId: input.launchId,
    storyId,
    attemptId: null,
  };
}

/**
 * Admits one launch, or replays the receipt of the same command. The command identity is
 * built only from what was submitted.
 */
export async function launchStory(
  db: Db,
  deps: LaunchDeps,
  actor: Actor,
  request: unknown,
): Promise<LaunchResult> {
  const parsed = launchInputSchema.safeParse(request);
  if (!parsed.success) return refused('invalid_selection');
  const input = parsed.data;
  const terms = quotedTerms(input.quoteToken);
  if (!terms) return refused('quote_invalid');

  const { envelope, texts } = selectionContent(input.selection);
  let intent: PreparedIntent;
  try {
    intent = await prepareIntent({
      envelope: {
        v: 1,
        kind: 'launch',
        actor: actor.userId,
        selection: envelope,
        openingPolicy: input.openingPolicy,
        quoteTokenDigest: terms.quoteTokenDigest,
        consent: terms.consent as JsonValue,
      },
      texts,
    });
  } catch (error) {
    if (error instanceof RangeError) return refused('invalid_selection');
    throw error;
  }

  const launch: Launch = { actor, input, intent };
  const { selection } = input;
  let result: LaunchResult;
  if (selection.kind === 'prepared') {
    result = await runUnfundedAdmission(db, (tx) =>
      preparedLaunch(tx, deps, launch, selection),
    );
  } else {
    const attemptId = randomUUID();
    result = await runFundedAdmission(
      db,
      deps.financeTransaction ?? financeTransaction,
      (tx, fin) => generatedLaunch(tx, fin, deps, launch, selection, attemptId),
    );
  }
  if (result.status === 'admitted') {
    try {
      await deps.hints?.storyChanged(result.storyId);
    } catch {
      // The admission is committed; a lost hint must not change its result.
    }
  }
  return result;
}
