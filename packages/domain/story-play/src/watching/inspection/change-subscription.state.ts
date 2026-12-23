/** One developer's pending change hint; hints that were not yet taken coalesce. */
export class ChangeSubscription {
  private pending = false;
  private wake: (() => void) | undefined;

  constructor(readonly storyId: string) {}

  hint(): void {
    this.pending = true;
    this.wake?.();
  }

  /** Lets a waiting `take` see that its caller left. */
  end(): void {
    this.wake?.();
  }

  /** Waits for a hint and takes it; false once the signal is aborted. */
  async take(signal: AbortSignal): Promise<boolean> {
    while (!signal.aborted) {
      if (!this.pending) {
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
        this.wake = undefined;
        continue;
      }
      this.pending = false;
      return true;
    }
    return false;
  }
}
