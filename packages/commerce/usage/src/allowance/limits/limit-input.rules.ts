/** The bounds of USG-67: an elapsed window lasts 60 to 527,040 whole minutes. */
const MIN_ELAPSED_MINUTES = 60;
const MAX_ELAPSED_MINUTES = 527_040;

/** USG-67: only an account has an elapsed window, and no other window has a duration. */
export const hasValidDuration = (limit: {
  window: string;
  accountId: string | null;
  durationMinutes: number | null;
}): boolean =>
  limit.window === 'elapsed'
    ? limit.accountId !== null &&
      limit.durationMinutes !== null &&
      limit.durationMinutes >= MIN_ELAPSED_MINUTES &&
      limit.durationMinutes <= MAX_ELAPSED_MINUTES
    : limit.durationMinutes === null;

export const DURATION_RULE =
  'an elapsed window of an account lasts 60 to 527,040 minutes; no other window has a duration';
