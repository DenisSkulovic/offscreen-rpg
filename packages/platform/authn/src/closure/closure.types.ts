/** The closed accounts that are more than a day past their 30 days. It names none of them. */
export interface OverdueErasures {
  readonly count: number;
  /** Of the oldest of these closures, and 0 where there is none. */
  readonly oldestAgeSeconds: number;
}
