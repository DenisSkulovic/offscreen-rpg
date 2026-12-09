import { and, desc, eq, sql } from 'drizzle-orm';
import { lockStoryRoot } from '@offscreen/stories';
import {
  lockActorAndPayer,
  type FinanceLock,
} from '@offscreen/usage/composition';
import { usageOperation } from '@offscreen/usage/db';
import type { Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../content/locks.js';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayCommand,
  type OPENING_BLOCKS,
} from '../db/tables/index.js';
import type { StoryPlayAuthorityByTransport } from '../execution/story-authority.js';
import { readStoryExecutionMode } from './story-execution-mode.js';
import {
  currentPlayer,
  readHead,
  readOpeningHold,
  slotTaken,
} from './eligibility.js';
import { createFundedAdmission } from './run-command.js';
import { openingAfter } from './records.js';
import { requireReadCommitted } from './transaction.js';
import { canonicalIntentJson, type JsonValue } from './intent.js';
import { currentTerms, readConsent, type QuotedConsent } from './consent.js';
import { AdmissionRefused } from './refusals.js';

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
type OpeningAdvanceDeps = {
  readonly authority: StoryPlayAuthorityByTransport;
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
  if (storyMode === undefined) {
    return { status: 'refused', code: 'not_available' };
  }
  const policy = deps.authority[storyMode];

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
  const { policy: holdPolicy, block } = await readOpeningHold(tx, storyId);
  // Only the explicit opening-start command admits a blocked or held foundation.
  if (block !== null) {
    return { status: 'blocked', storyId, block: block as OpeningBlock };
  }
  if (holdPolicy === 'hold') {
    return { status: 'not_due', reason: 'held' };
  }
  // The story's mode is not configured here: keep the foundation recoverable by the
  // explicit opening start, never another transport.
  if (policy === undefined) {
    return blockOpening(
      tx,
      storyId,
      initializationAdmissionId,
      'funding_unavailable',
    );
  }

  const consent = readConsent(launch.intent);
  if (
    !participant ||
    !consentCoversOpening(consent, currentTerms(policy, ['opening'])) ||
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
  // An initialization funded under a retired mission permission never advances automatically.
  const [initialization] = await tx
    .select({ missionPermissionId: usageOperation.livePermissionId })
    .from(storyPlayAttempt)
    .innerJoin(
      usageOperation,
      eq(usageOperation.id, storyPlayAttempt.usageOperationId),
    )
    .where(eq(storyPlayAttempt.id, beginAttemptId));
  if (initialization?.missionPermissionId !== null) {
    return unfunded();
  }
  try {
    const admitted = await createFundedAdmission(
      {
        tx,
        fin,
        actorId,
        accountId: payer.accountId,
        memberId: participant.memberId,
        intent,
        policy,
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
