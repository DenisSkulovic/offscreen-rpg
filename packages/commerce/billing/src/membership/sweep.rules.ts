/** What one phase of a sweep did: how many items it took and the code of each that failed (BIL-117). */
export interface PhaseCount {
  readonly taken: number;
  readonly failures: readonly string[];
}

/** What working one item off answered; `undefined` when it has nothing to say. */
export type ItemAnswer =
  | string
  | {
      readonly kind: string;
      readonly code?: string;
      readonly outcome?: string;
    }
  | undefined;

const MAX_LIMIT = 500;

/** How many items of each kind one sweep takes (BIL-35, BIL-132). */
export function readSweepLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new RangeError(
      `limit must be a whole number from 1 to ${String(MAX_LIMIT)}`,
    );
  }
  return limit;
}

/** The code of an item that failed, or `undefined` when it did not (BIL-118 to BIL-120). */
export function failureCode(answer: ItemAnswer): string | undefined {
  if (answer === undefined || typeof answer === 'string') {
    return undefined;
  }
  if (answer.kind === 'failed' || answer.kind === 'retry_later') {
    return answer.code ?? answer.kind;
  }
  return answer.outcome === 'failed' ? 'event_given_up' : undefined;
}
