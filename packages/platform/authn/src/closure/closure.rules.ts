/** How long a closed account can be restored: 30 times 24 hours, not calendar days (AN-122). */
export const RESTORE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** How long after it was handed out an account is not handed out again (AN-124). */
export const ERASURE_LEASE_MS = 30 * 60 * 1000;

/** How long past the 30 days an account may stand before it counts as overdue (AN-126). */
export const ERASURE_OVERDUE_MS = 24 * 60 * 60 * 1000;

export function restorableUntil(closedAt: Date): Date {
  return new Date(closedAt.getTime() + RESTORE_WINDOW_MS);
}

export function isRestorable(closedAt: Date, at: Date): boolean {
  return at <= restorableUntil(closedAt);
}
