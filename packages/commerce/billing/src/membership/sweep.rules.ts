/** How many items of each kind one sweep takes (BIL-35). */
export function readSweepLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new RangeError('limit must be a whole number from 1 to 500');
  }
  return limit;
}

/** What one phase of a sweep did: how many items it took and the code of each that failed. */
export interface PhaseCount {
  readonly taken: number;
  readonly failures: readonly string[];
}

/** What working one item off answered; `undefined` when it has nothing to say. */
export type ItemAnswer =
  | string
  | {
      readonly status: string;
      readonly code?: string;
      readonly outcome?: string;
    }
  | undefined;

/** The code of an item that failed (BIL-24), or null when it did not. */
export function failureCode(answer: ItemAnswer): string | null {
  if (answer === undefined || typeof answer === 'string') {
    return null;
  }
  if (answer.status === 'failed' || answer.status === 'retry_later') {
    return answer.code ?? answer.status;
  }
  return answer.outcome === 'failed' ? 'event_given_up' : null;
}
