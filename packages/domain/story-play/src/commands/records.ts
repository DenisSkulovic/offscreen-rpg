import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables/index.js';
import type { OPENING_POLICIES } from '../schemas/commands.js';
import type { ExecutionMode } from '../schemas/selection.js';
import type { Head } from './eligibility.js';

/** What a new admission is for, with only the facts that purpose has. */
export type NewAdmission =
  | {
      readonly purpose: 'initialization';
      readonly openingPolicy: (typeof OPENING_POLICIES)[number];
    }
  | { readonly purpose: 'prepared-opening' }
  | GeneratedAdmission;

/** An admission based on a published head; build it with the functions below. */
export type GeneratedAdmission =
  | { readonly purpose: 'opening'; readonly baseSequence: number }
  | {
      readonly purpose: 'continuation';
      readonly baseSequence: number;
      readonly chosenOptionOrdinal: number;
    };

/*
 * Eligibility has already refused anything a player can cause, so a head or option that
 * fails these checks is a defect.
 */

function headSequence(head: Head, kind: 'foundation' | 'passage'): number {
  if (
    head.kind !== kind ||
    !Number.isSafeInteger(head.sequence) ||
    head.sequence <= 0
  ) {
    throw new Error(
      `expected a ${kind} head, found ${head.kind} at ${String(head.sequence)}`,
    );
  }
  return head.sequence;
}

/** The opening that follows a foundation head. */
export const openingAfter = (head: Head): GeneratedAdmission => ({
  purpose: 'opening',
  baseSequence: headSequence(head, 'foundation'),
});

/** The continuation that follows a passage head and the chosen option. */
export function continuationAfter(
  head: Head,
  chosenOptionOrdinal: number,
): GeneratedAdmission {
  if (!Number.isSafeInteger(chosenOptionOrdinal) || chosenOptionOrdinal < 0) {
    throw new Error(`invalid option ordinal: ${String(chosenOptionOrdinal)}`);
  }
  return {
    purpose: 'continuation',
    baseSequence: headSequence(head, 'passage'),
    chosenOptionOrdinal,
  };
}

export async function persistAdmission(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly admission: NewAdmission;
    readonly memberId: string;
    readonly configurationRevision: number;
    readonly intent: string;
    /** Required for root admissions; must be absent for continuations. */
    readonly executionMode?: ExecutionMode | undefined;
    /** Absent for prepared-opening, which uses no model. */
    readonly compositionDigest?: string | undefined;
  },
): Promise<string> {
  const admissionId = randomUUID();
  const root =
    input.admission.purpose === 'initialization' ||
    input.admission.purpose === 'prepared-opening';
  if (root && input.executionMode === undefined) {
    throw new Error('root admissions require executionMode');
  }
  if (!root && input.executionMode !== undefined) {
    throw new Error('non-root admissions must not set executionMode');
  }
  await tx.insert(storyPlayAdmission).values({
    id: admissionId,
    storyId: input.storyId,
    ...purposeColumns(input.admission),
    // Set later, only on an initialization whose opening could not be admitted.
    openingBlock: null,
    memberId: input.memberId,
    configurationRevision: input.configurationRevision,
    compositionDigest: input.compositionDigest ?? null,
    executionMode: input.executionMode ?? null,
    intent: input.intent,
  });
  return admissionId;
}

/** The columns that differ by purpose, as the table's CHECKs require them. */
function purposeColumns(admission: NewAdmission) {
  const absent = {
    baseSequence: 0,
    baseKind: null,
    openingPolicy: null,
    chosenOptionOrdinal: null,
  };
  switch (admission.purpose) {
    case 'initialization':
    case 'prepared-opening':
      return { ...absent, ...admission };
    case 'opening':
      return { ...absent, ...admission, baseKind: 'foundation' as const };
    case 'continuation':
      return { ...absent, ...admission, baseKind: 'passage' as const };
  }
}

/** An attempt whose id is already the Usage `taskId` of its opened operation (start pending). */
export async function insertFundedAttempt(
  tx: Tx,
  input: {
    readonly attemptId: string;
    readonly admissionId: string;
    readonly ordinal: number;
    readonly usageOperationId: string;
  },
): Promise<void> {
  await tx.insert(storyPlayAttempt).values({
    id: input.attemptId,
    admissionId: input.admissionId,
    ordinal: input.ordinal,
    status: 'running',
    usageOperationId: input.usageOperationId,
  });
}
