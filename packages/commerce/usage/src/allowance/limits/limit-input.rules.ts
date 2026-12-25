interface WindowInput {
  readonly window: string;
  readonly accountId: string | null;
  readonly durationMinutes: number | null;
}

export const DURATION_RULE =
  'an elapsed window of an account lasts 60 to 527,040 minutes; no other window has a duration';

/** The shortest and the longest elapsed window, in whole minutes (USG-268). */
const MIN_ELAPSED_MINUTES = 60;
const MAX_ELAPSED_MINUTES = 527_040;

/** Only an account has an elapsed window, and no other window has a duration (USG-91, USG-268). */
export function hasValidDuration({
  window,
  accountId,
  durationMinutes,
}: WindowInput): boolean {
  if (window !== 'elapsed') {
    return durationMinutes === null;
  }
  return (
    accountId !== null &&
    durationMinutes !== null &&
    durationMinutes >= MIN_ELAPSED_MINUTES &&
    durationMinutes <= MAX_ELAPSED_MINUTES
  );
}
