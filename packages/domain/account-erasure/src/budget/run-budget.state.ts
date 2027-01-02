/** AE-9. */
const ACCOUNTS_PER_RUN = 20;
/** AE-10; shorter than the 30 minutes for which an account is held (AN-124). */
const BEGINS_FOR_MS = 10 * 60_000;

/** What one run may still begin. Made for each run. */
export class RunBudgetState {
  private accounts = 0;
  private readonly endsAt: number;

  constructor(private readonly clock: () => number) {
    this.endsAt = clock() + BEGINS_FOR_MS;
  }

  allowsBeginning(): boolean {
    return this.clock() < this.endsAt;
  }

  allowsAccount(): boolean {
    return this.accounts < ACCOUNTS_PER_RUN && this.allowsBeginning();
  }

  takeAccount(): void {
    this.accounts += 1;
  }
}
