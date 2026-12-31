/** How long a closed account can be restored: 30 times 24 hours, not calendar days (AN-122). */
const RESTORE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export function restorableUntil(closedAt: Date): Date {
  return new Date(closedAt.getTime() + RESTORE_WINDOW_MS);
}

export function isRestorable(closedAt: Date, at: Date): boolean {
  return at <= restorableUntil(closedAt);
}
