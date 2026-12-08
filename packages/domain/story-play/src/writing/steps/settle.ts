import { sql } from 'drizzle-orm';
import {
  financeTransaction,
  observeAttempt,
  type AttemptBinding,
  type FinanceResult,
  type RunRef,
} from '@offscreen/usage/composition';
import type { Db } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import type { FenceIdentity } from '../attempts/fence.js';
import { ContentErasedError } from '../../content/errors.js';
import { referenceContent } from '../../content/write.js';
import type { STEP_STATUSES } from '../../db/tables/index.js';
import {
  buildObservation,
  correlationOf,
  scriptedEvidenceSource,
  type StepEvidence,
} from './binding.js';
import {
  insertBodies,
  prepareBodies,
  type CapturedBody,
  type StepBody,
} from './capture.js';
import { lockStepAttempt, type StoredStep } from './reserve.js';

/**
 * Result bytes first (DUR §7.1 step 4): the body is stored as `optional` content before
 * settlement and has no financial meaning on its own. The request was already authorized,
 * so this needs the caller's executor only, not a `running` attempt or play authority. An
 * erased digest writes nothing and must not stop settlement. Null: an erasure is pending
 * for the attempt, nothing was stored and the result must not be used.
 */
export async function storeResult(
  db: Db,
  identity: Pick<FenceIdentity, 'storyId' | 'attemptId' | 'executorRef'>,
  result: StepBody,
): Promise<CapturedBody | null> {
  const prepared = await prepareBodies([result]);
  return db.transaction(async (tx) => {
    await lockContentScopeShared(tx, identity.storyId);
    const attempt = await lockStepAttempt(tx, identity);
    if (attempt.erasurePending) return null;
    const [stored] = await insertBodies(tx, identity.storyId, prepared);
    return stored!;
  });
}

interface ObservedStep extends Pick<
  FenceIdentity,
  'storyId' | 'userId' | 'attemptId' | 'executorRef'
> {
  readonly run: RunRef;
  readonly stepId: string;
  readonly try: number;
  /** From T1. */
  readonly binding: AttemptBinding;
  readonly observedAt: string;
}

export interface SettleStepInput extends ObservedStep {
  /** A null amount is an unknown cost: the reservation stays held. */
  readonly evidence: StepEvidence;
  readonly outcome:
    | {
        readonly status: 'answer' | 'proposals';
        /** The digest `storeResult` returned. */
        readonly resultDigest: string;
      }
    | {
        readonly status: 'refused' | 'failed' | 'cancelled';
        readonly reason: string;
      };
  readonly usageSummary?: Readonly<Record<string, unknown>>;
}

export interface SettleStepDeps {
  /** Usage observation; replaced only by unit tests. */
  readonly observeAttempt?: typeof observeAttempt;
}

export type FinancialDisposition = 'compatible' | 'held' | 'unresolved';

export type SettledStep =
  /** The stored step and how Usage finished financially. */
  | ({ readonly kind: 'settled'; readonly financialDisposition: FinancialDisposition } & StoredStep)
  /** Nothing was written. */
  | { readonly kind: 'refused'; readonly reason: string };

type Observed =
  | {
      readonly kind: 'applied';
      readonly financialDisposition: FinancialDisposition;
      readonly step: StoredStep;
    }
  | { readonly kind: 'refused'; readonly reason: string };

function financialDispositionOf(
  result:
    | { readonly status: 'applied'; readonly state: string; readonly held: boolean }
    | { readonly status: 'conflict' },
): FinancialDisposition {
  if (result.status === 'conflict' || result.held) return 'held';
  if (result.state === 'settled') return 'compatible';
  return 'unresolved';
}

const stepRow = (input: ObservedStep) =>
  sql`attempt_id = ${input.attemptId} and step_id = ${input.stepId}
    and logical_attempt_id = ${String(input.try)}`;

/**
 * One observation under the finance lock, then the scope lock, the attempt and the step
 * row. Late evidence is accepted: no play authority and no `running` attempt is needed,
 * only the caller's executor and Run.
 */
function observeStep(
  db: Db,
  deps: SettleStepDeps,
  input: ObservedStep,
  kind: 'final_charge' | 'uncertain',
  evidence: StepEvidence,
  record: (
    tx: Parameters<typeof observeAttempt>[0],
    step: StoredStep,
    /** Read under the attempt row lock. */
    erasurePending: boolean,
    financialDisposition: FinancialDisposition,
  ) => Promise<StoredStep>,
): Promise<FinanceResult<Observed>> {
  const observe = deps.observeAttempt ?? observeAttempt;
  return financeTransaction(db, async (tx, fin): Promise<Observed> => {
    await lockContentScopeShared(tx, input.storyId);
    const attempt = await lockStepAttempt(tx, input);
    const { rows } = await tx.execute<{
      status: (typeof STEP_STATUSES)[number];
      reason: string | null;
      usage_attempt_id: string | null;
    }>(sql`
      select status, reason, usage_attempt_id from story_play_step
      where ${stepRow(input)} for update`);
    const row = rows[0];
    if (row === undefined) throw new Error('story play step is missing');
    if (row.usage_attempt_id === null || row.status === 'reserved')
      return { kind: 'refused', reason: 'not_dispatched' };

    const result = await observe(
      tx,
      fin,
      scriptedEvidenceSource(),
      input.run,
      row.usage_attempt_id,
      correlationOf(input.binding),
      buildObservation({
        kind,
        binding: input.binding,
        evidence,
        actorId: input.userId,
        source: 'runtime',
        observedAt: input.observedAt,
      }),
    );
    if (result.status === 'denied')
      return { kind: 'refused', reason: result.reason };
    // A recorded conflict has an observation to commit; a bare one wrote nothing.
    if (result.status !== 'applied' && !('observationId' in result))
      return { kind: 'refused', reason: result.status };
    const financialDisposition = financialDispositionOf(
      result.status === 'conflict' ? result : result,
    );
    return {
      kind: 'applied',
      financialDisposition,
      step: await record(
        tx,
        { status: row.status, reason: row.reason },
        attempt.erasurePending,
        financialDisposition,
      ),
    };
  });
}

const settled = (
  result: FinanceResult<Observed>,
): FinanceResult<SettledStep> => {
  if (result.status !== 'committed') return result;
  const { value } = result;
  return {
    status: 'committed',
    value:
      value.kind === 'refused'
        ? value
        : {
            kind: 'settled',
            financialDisposition: value.financialDisposition,
            ...value.step,
          },
  };
};

/**
 * Transaction B (DUR §7.1 step 5): the charge, the result's promotion and the step's
 * terminal state commit together. An erased result, or any result of an attempt with an
 * erasure pending, still settles and is recorded `failed`/`content-erased` without a
 * digest. A terminal step is returned unchanged. An
 * unknown commit is rerun once with identical facts.
 */
export async function settleStep(
  db: Db,
  input: SettleStepInput,
  deps: SettleStepDeps = {},
): Promise<FinanceResult<SettledStep>> {
  const { outcome } = input;
  const once = () =>
    observeStep(
      db,
      deps,
      input,
      input.evidence.amountLexeme === null ? 'uncertain' : 'final_charge',
      input.evidence,
      async (tx, step, erasurePending, financialDisposition) => {
        if (step.status !== 'dispatched') return step;
        let status: StoredStep['status'];
        let reason: string | null;
        let digest: string | null;
        if (financialDisposition === 'held') {
          status = 'failed';
          reason = 'settled-held';
          digest = null;
        } else if (financialDisposition === 'unresolved') {
          status = 'unknown';
          reason = 'financial-settlement-unresolved';
          digest = null;
        } else {
          status = outcome.status;
          reason = 'reason' in outcome ? outcome.reason : null;
          digest = 'resultDigest' in outcome ? outcome.resultDigest : null;
          const dropResult = () => {
            status = 'failed';
            reason = 'content-erased';
            digest = null;
          };
          if (digest !== null && erasurePending) dropResult();
          else if (digest !== null) {
            try {
              await referenceContent(tx, input.storyId, digest);
            } catch (error) {
              // Thrown before any write, so the transaction stays usable.
              if (!(error instanceof ContentErasedError)) throw error;
              dropResult();
            }
          }
        }
        const summary = input.usageSummary
          ? JSON.stringify(input.usageSummary)
          : null;
        await tx.execute(sql`
          update story_play_step
          set status = ${status}, reason = ${reason}, result_digest = ${digest},
              usage_summary = ${summary}::jsonb, terminal_at = now()
          where ${stepRow(input)} and status = 'dispatched'`);
        return { status, reason };
      },
    );
  const first = await once();
  return settled(first.status === 'commitUnknown' ? await once() : first);
}

/**
 * The provider's effect id as soon as it is known (DUR §7.2), as an `uncertain`
 * observation. The step row is not changed.
 */
export async function recordEffectId(
  db: Db,
  input: ObservedStep & { readonly providerEffectId: string },
  deps: SettleStepDeps = {},
): Promise<FinanceResult<SettledStep>> {
  return settled(
    await observeStep(
      db,
      deps,
      input,
      'uncertain',
      {
        providerEffectId: input.providerEffectId,
        amountLexeme: null,
        measurements: [],
      },
      async (_tx, step, _erasurePending, _financialDisposition) => step,
    ),
  );
}
