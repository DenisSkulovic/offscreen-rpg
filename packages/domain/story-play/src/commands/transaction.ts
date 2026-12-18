import { sql } from 'drizzle-orm';
import { StoryCreationRefused } from '@offscreen/stories';
import type {
  financeTransaction,
  FinanceLock,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { PublicationRefusal } from '../publication/prepare.js';
import {
  AdmissionRefused,
  refused,
  storyCreationRefusalCode,
  fundingRefusalCode,
  type Refused,
  type Unknown,
} from './refusals.js';

/**
 * Thrown, so the caller's transaction rolls back, when admission is not run at READ COMMITTED:
 * the locks and the receipt replay rely on seeing rows committed before the lock was granted.
 */
export class IsolationLevelRefused extends Error {
  constructor(readonly found: string) {
    super(
      `a story command requires a READ COMMITTED transaction, found ${found}`,
    );
    this.name = 'IsolationLevelRefused';
  }
}

export async function requireReadCommitted(tx: Tx): Promise<void> {
  const { rows } = await tx.execute<{ level: string }>(
    sql`select current_setting('transaction_isolation') as level`,
  );
  const level = rows[0]?.level ?? 'unknown';
  if (level !== 'read committed') {
    throw new IsolationLevelRefused(level);
  }
}

/** The thrown refusals of an admission body; anything else is a defect and propagates. */
function thrownRefusal(error: unknown): Refused {
  if (error instanceof AdmissionRefused) {
    return refused(error.refusal);
  }
  if (error instanceof StoryCreationRefused) {
    return refused(storyCreationRefusalCode(error.outcome.kind));
  }
  if (error instanceof PublicationRefusal && error.code === 'selection-stale') {
    return refused('selection_stale');
  }
  throw error;
}

/** Best effort, after a committed admission only: a lost hint must not change its result. */
export async function hintStoryChanged(
  hints: { storyChanged(storyId: string): void | Promise<void> } | undefined,
  storyId: string,
): Promise<void> {
  try {
    await hints?.storyChanged(storyId);
  } catch {
    // The admission is committed; the hint is only a refresh signal.
  }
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
      return refused(fundingRefusalCode(result.reason));
    case 'conflict':
      return refused('operation_conflict');
  }
}

/** One READ COMMITTED transaction without the finance lock, with the same mapping. */
export async function runPreparedLaunchTransaction<T>(
  db: Db,
  body: (tx: Tx) => Promise<T>,
): Promise<T | Refused | Unknown> {
  const phase = { bodyFinished: false };
  const bodyFinished = (): boolean => phase.bodyFinished;
  try {
    return await db.transaction(
      async (tx) => {
        const value = await body(tx);
        phase.bodyFinished = true;
        return value;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (bodyFinished()) {
      return { status: 'commitUnknown' };
    }
    return thrownRefusal(error);
  }
}
