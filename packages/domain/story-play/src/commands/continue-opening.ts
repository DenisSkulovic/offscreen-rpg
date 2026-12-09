import { and, desc, eq, sql } from 'drizzle-orm';
import { lockStoryRoot } from '@offscreen/stories';
import {
  lockActorAndPayer,
  type FinanceLock,
} from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../content/locks.js';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayCommand,
  type OPENING_BLOCKS,
} from '../db/tables/index.js';
import {
  resolveCommandAuthority,
  type StoryPlayAuthorityByTransport,
  type StoryPlayRuntimeContext,
} from '../execution/story-authority.js';
import type { StoryPlayAuthorityDeps } from '../writing/usage.js';
import { readStoryExecutionMode } from './story-execution-mode.js';
import {
  currentPlayer,
  readHead,
  readOpeningHold,
  slotTaken,
} from './eligibility.js';
import type { LivePermissionBinding } from '../execution/local-live-funding.js';
import {
  isLiveAuthority,
  isLiveTransport,
  liveOpeningPermissionFromInitialization,
} from './live-binding.js';
import { openAttemptOperation } from './funding.js';
import { createFundedAdmission } from './run-command.js';
import {
  insertFundedAttempt,
  openingAfter,
  persistAdmission,
} from './records.js';
import { admissionCompositionDigest } from '../writing/composition-digest.js';
import { randomUUID } from 'node:crypto';
import { requireReadCommitted } from './transaction.js';
import { canonicalIntentJson, type JsonValue } from './intent.js';
import { currentTerms, readConsent, type QuotedConsent } from './consent.js';
import { AdmissionRefused, refuse } from './refusals.js';
import { readCaptureForAdmission } from '@offscreen/stories';

/** The Begin consent lasts as long as the initialization attempt's deadline. */
const CONSENT_HOURS = 24;

export type OpeningBlock = (typeof OPENING_BLOCKS)[number];

export type OpeningAdvanceResult =
  | {
      /** `exists`: the slot is already admitted; nothing was written. */
      readonly status: 'admitted' | 'exists';
      readonly storyId: string;
      readonly admissionId: string;
      readonly attemptId: string;
    }
  | {
      readonly status: 'blocked';
      readonly storyId: string;
      readonly block: OpeningBlock;
    }
  | {
      /** A development hold, or a head that is not a foundation. Nothing was written. */
      readonly status: 'not_due';
      readonly reason: 'held' | 'wrong_head';
    }
  | { readonly status: 'refused'; readonly code: 'not_available' };

/** The current opening terms are no worse than what the player consented to at Begin. */
export function consentCoversOpening(
  consent: QuotedConsent,
  current: QuotedConsent,
): boolean {
  const consented = consent.phaseCaps.opening;
  const cap = current.phaseCaps.opening;
  return (
    consent.priceDigest === current.priceDigest &&
    consent.route?.routeId === current.route?.routeId &&
    consent.route?.routeVersion === current.route?.routeVersion &&
    consented !== undefined &&
    cap !== undefined &&
    BigInt(cap) <= BigInt(consented)
  );
}

/** The newest attempt of the admission that occupies the slot after `baseSequence`. */
async function slotAttempt(
  tx: Tx,
  storyId: string,
  baseSequence: number,
): Promise<{ admissionId: string; attemptId: string }> {
  const [row] = await tx
    .select({
      admissionId: storyPlayAdmission.id,
      attemptId: storyPlayAttempt.id,
    })
    .from(storyPlayAdmission)
    .innerJoin(
      storyPlayAttempt,
      eq(storyPlayAttempt.admissionId, storyPlayAdmission.id),
    )
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        eq(storyPlayAdmission.baseSequence, baseSequence),
      ),
    )
    .orderBy(desc(storyPlayAttempt.ordinal))
    .limit(1);
  if (!row) {
    throw new Error('the opening admission has no attempt');
  }
  return row;
}

async function withinConsentTime(tx: Tx, attemptId: string): Promise<boolean> {
  const { rows } = await tx.execute<{ live: boolean }>(
    sql`select clock_timestamp() < ${storyPlayAttempt.startedAt} + make_interval(hours => ${CONSENT_HOURS}::int) as "live" from ${storyPlayAttempt} where ${storyPlayAttempt.id} = ${attemptId}`,
  );
  return rows[0]?.live === true;
}

/** Called under the story root lock. An existing block is never replaced or cleared. */
async function blockOpening(
  tx: Tx,
  storyId: string,
  initializationAdmissionId: string,
  block: OpeningBlock,
): Promise<OpeningAdvanceResult> {
  await tx
    .update(storyPlayAdmission)
    .set({ openingBlock: block })
    .where(eq(storyPlayAdmission.id, initializationAdmissionId));
  return { status: 'blocked', storyId, block };
}

/**
 * Production auto-advance from the foundation to the opening, under the consent given at
 * Begin (shared contracts section 1.3). The caller owns the finance transaction and commits
 * every returned result, including `blocked`. Repeating the call is safe.
 */
type OpeningAdvanceDeps = StoryPlayAuthorityDeps & {
  readonly authority?: StoryPlayAuthorityByTransport | undefined;
  readonly storyRuntime?: StoryPlayRuntimeContext | undefined;
};

export async function admitOpeningInTransaction(
  tx: Tx,
  fin: FinanceLock,
  deps: OpeningAdvanceDeps,
  { initializationAdmissionId }: { readonly initializationAdmissionId: string },
): Promise<OpeningAdvanceResult> {
  await requireReadCommitted(tx);
  // The launch receipt is immutable, so it is read before the locks to name the actor.
  const [launch] = await tx
    .select({
      actorUserId: storyPlayCommand.actorUserId,
      storyId: storyPlayCommand.storyId,
      intent: storyPlayCommand.intent,
      attemptId: storyPlayCommand.attemptId,
    })
    .from(storyPlayCommand)
    .where(
      and(
        eq(storyPlayCommand.admissionId, initializationAdmissionId),
        eq(storyPlayCommand.kind, 'launch'),
      ),
    );
  if (!launch?.attemptId) {
    return { status: 'refused', code: 'not_available' };
  }
  const { actorUserId: actorId, storyId, attemptId: beginAttemptId } = launch;
  const storyMode = await readStoryExecutionMode(tx, storyId);
  if (!storyMode.ok) {
    return { status: 'refused', code: 'not_available' };
  }
  const authority = resolveCommandAuthority(deps, storyMode.mode);

  const payer = await lockActorAndPayer(tx, fin, actorId);
  if (!(await lockStoryRoot(tx, storyId))) {
    return { status: 'refused', code: 'not_available' };
  }
  const participant = await currentPlayer(tx, storyId, actorId);
  await lockContentScopeShared(tx, storyId);

  const head = await readHead(tx, storyId);
  if (head?.kind !== 'foundation') {
    return { status: 'not_due', reason: 'wrong_head' };
  }
  if (await slotTaken(tx, storyId, head.sequence)) {
    return {
      status: 'exists',
      storyId,
      ...(await slotAttempt(tx, storyId, head.sequence)),
    };
  }
  const { policy, block } = await readOpeningHold(tx, storyId);
  // Only the explicit opening-start command admits a blocked or held foundation.
  if (block !== null) {
    return { status: 'blocked', storyId, block: block as OpeningBlock };
  }
  if (policy === 'hold') {
    return { status: 'not_due', reason: 'held' };
  }

  const consent = readConsent(launch.intent);
  if (
    !participant ||
    !consentCoversOpening(
      consent,
      currentTerms(authority.policy, ['opening']),
    ) ||
    !(await withinConsentTime(tx, beginAttemptId))
  ) {
    return blockOpening(
      tx,
      storyId,
      initializationAdmissionId,
      'consent_expired',
    );
  }

  const unfunded = () =>
    blockOpening(tx, storyId, initializationAdmissionId, 'funding_unavailable');
  if (payer.status === 'denied') {
    return unfunded();
  }
  const intent = canonicalIntentJson({
    v: 1,
    kind: 'opening-advance',
    actor: actorId,
    storyId,
    initializationAdmissionId,
    consent: consent as JsonValue,
  });
  try {
    const admitted = isLiveTransport(authority)
      ? await (async () => {
          const [initAttempt] = await tx
            .select({
              usageOperationId: storyPlayAttempt.usageOperationId,
            })
            .from(storyPlayAttempt)
            .where(eq(storyPlayAttempt.id, beginAttemptId));
          if (!initAttempt?.usageOperationId) {
            return refuse('live_permission_missing');
          }
          const livePermission = await liveOpeningPermissionFromInitialization(
            tx,
            fin,
            initAttempt.usageOperationId,
            isLiveAuthority(authority) ? authority.liveAuthority : undefined,
          );
          const attemptId = randomUUID();
          const usageOperationId = await openAttemptOperation(tx, fin, authority, {
            purpose: 'opening',
            affordable: ['opening'],
            attemptId,
            actorId,
            accountId: payer.accountId,
            storyId,
            livePermission,
          });
          const capture = await readCaptureForAdmission(tx, storyId);
          const admissionId = await persistAdmission(tx, {
            storyId,
            admission: openingAfter(head),
            memberId: participant.memberId,
            configurationRevision: capture.configurationRevision,
            intent,
            compositionDigest: admissionCompositionDigest(
              authority.policy,
              'opening',
              capture,
            ),
          });
          await insertFundedAttempt(tx, {
            attemptId,
            admissionId,
            ordinal: 1,
            usageOperationId,
          });
          return { admissionId, attemptId };
        })()
      : await createFundedAdmission(
          authority,
          {
            tx,
            fin,
            actorId,
            accountId: payer.accountId,
            memberId: participant.memberId,
            intent,
            authority,
          },
          { storyId, admission: openingAfter(head) },
        );
    return { status: 'admitted', storyId, ...admitted };
  } catch (error) {
    // A funding refusal is raised before the first Usage or Story Play write.
    if (error instanceof AdmissionRefused) {
      return unfunded();
    }
    throw error;
  }
}
