import { ConfigurationError } from '../config/env.errors.js';

/** WRK-70: a namespace that keeps its histories for another period than declared is refused. */
export function checkHistoryRetention(
  declaredSeconds: number | undefined,
  reportedSeconds: number | undefined,
): void {
  if (reportedSeconds === undefined || reportedSeconds !== declaredSeconds) {
    throw new ConfigurationError(
      'Invalid Worker configuration: TEMPORAL_HISTORY_RETENTION',
    );
  }
}
