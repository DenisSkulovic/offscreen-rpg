import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import {
  checkHeadroom,
  openOperation,
  type FinanceLock,
} from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/db';
import type { WriterPurpose } from '../writing/policy.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import { admissionCompositionDigest } from '../writing/composition-digest.js';
import { taskKeyOf } from '../writing/usage.js';
import {
  insertFundedAttempt,
  persistAdmission,
  type GeneratedAdmission,
} from './records.js';
import { fundingRefusalCode, refuse } from './refusals.js';

const ATTEMPT_DEADLINE_HOURS = 24;

/** The transaction's `now()` plus the deadline, so it equals `started_at` plus 24 hours. */
async function attemptDeadline(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ deadlineMs: string }>(
    sql`select floor(extract(epoch from now() + make_interval(hours => ${ATTEMPT_DEADLINE_HOURS}::int)) * 1000)::bigint::text as "deadlineMs"`,
  );
  const [row] = rows;
  if (!row) {
    throw new Error('the database clock returned no row');
  }
  return new Date(Number(row.deadlineMs)).toISOString();
}

/**
 * Step 6: the caps of `affordable` (one or two phases) must fit together, then this
 * attempt's operation holds its own cap. Refusals throw `AdmissionRefused`.
 */
export async function openAttemptOperation(
  tx: Tx,
  fin: FinanceLock,
  policy: WriterAdmissionPolicy,
  input: {
    readonly purpose: WriterPurpose;
    readonly affordable: readonly WriterPurpose[];
    readonly attemptId: string;
    readonly actorId: string;
    /** From `lockPayer`. */
    readonly accountId: string;
    readonly storyId: string;
  },
): Promise<string> {
  const { accountId, storyId, purpose } = input;
  const mode = policy[purpose].transport;
  const headroom = await checkHeadroom(tx, fin, {
    accountId,
    mode,
    amountMicrousd: input.affordable.reduce(
      (sum, phase) => sum + BigInt(policy[phase].capMicrousd),
      0n,
    ),
  });
  if (headroom.status === 'denied') {
    return refuse(fundingRefusalCode(headroom.reason));
  }
  const opened = await openOperation(tx, fin, {
    taskKey: taskKeyOf(input.attemptId),
    mode,
    accountId,
    capMicrousd: BigInt(policy[purpose].capMicrousd),
    maxAttempts: policy[purpose].maxPhysicalDispatches,
    deadline: await attemptDeadline(tx),
    actorId: input.actorId,
    purpose,
    storyId,
  });
  if (opened.status === 'denied') {
    return refuse(fundingRefusalCode(opened.reason));
  }
  // The attempt id is new, so no operation can already exist for it.
  if (opened.status !== 'opened') {
    throw new Error(`unexpected operation outcome: ${opened.status}`);
  }
  return opened.operationId;
}

/** What the story root lock holder knows once the command is new and authorized. */
export interface CommandContext {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  readonly memberId: string;
  readonly accountId: string;
  readonly intent: string;
  readonly policy: WriterAdmissionPolicy;
}

/**
 * A new generated admission and its first funded attempt. The envelope is opened before the
 * first Story Play write.
 */
export async function createFundedAdmission(
  context: CommandContext & { readonly actorId: string },
  input: {
    readonly storyId: string;
    readonly admission: GeneratedAdmission;
  },
): Promise<{ admissionId: string; attemptId: string }> {
  const { tx, fin, policy } = context;
  const { storyId, admission } = input;
  const { purpose } = admission;
  const attemptId = randomUUID();
  const usageOperationId = await openAttemptOperation(tx, fin, policy, {
    purpose,
    affordable: [purpose],
    attemptId,
    actorId: context.actorId,
    accountId: context.accountId,
    storyId,
  });
  const capture = await readCaptureForAdmission(tx, storyId);
  const admissionId = await persistAdmission(tx, {
    storyId,
    admission,
    memberId: context.memberId,
    configurationRevision: capture.configurationRevision,
    intent: context.intent,
    compositionDigest: await admissionCompositionDigest(
      policy,
      purpose,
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
}
