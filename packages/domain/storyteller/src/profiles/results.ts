/** Business outcomes are values; only unexpected failures throw. */
export type Refusal =
  | { status: 'not-available' }
  | { status: 'operation-conflict' }
  | { status: 'stale-revision'; headRevisionId: string }
  | { status: 'last-owner' }
  | { status: 'unknown-skill' }
  /** Two selected skill versions share one skill name; the set cannot mount. */
  | { status: 'ambiguous-skill' }
  | { status: 'revision-not-found' };

export interface Applied {
  status: 'applied';
  profileId: string;
  /** The revision the operation produced or returned; null for member and archive operations. */
  revisionId: string | null;
  /** True when the stored receipt result was returned and nothing was written. */
  replayed: boolean;
}

export type MutationResult = Applied | Refusal;

/** Thrown inside a transaction to roll it back with a business outcome. */
export class Rollback extends Error {
  constructor(readonly outcome: Refusal) {
    super(outcome.status);
    this.name = 'Rollback';
  }
}

export async function inTransaction<T extends { status: string }>(
  run: () => Promise<T>,
): Promise<T | Refusal> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Rollback) {
      return error.outcome;
    }
    throw error;
  }
}
