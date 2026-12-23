/** The provider ids one stream has named, and the records of them still being written. */
export class EarlyEffectsState {
  private readonly seen = new Set<string>();
  private readonly pending: Promise<void>[] = [];

  /** True the first time an id is named. */
  note(effectId: string): boolean {
    if (this.seen.has(effectId)) {
      return false;
    }
    this.seen.add(effectId);
    return true;
  }

  track(record: Promise<void>): void {
    this.pending.push(record);
  }

  async settled(): Promise<void> {
    await Promise.allSettled(this.pending);
  }
}
